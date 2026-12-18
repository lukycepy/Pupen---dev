import { ImapFlow } from 'imapflow';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { addDays, todayPrague } from '@/lib/calendar';
import { acquireCronLock, cronAuthorized, recordCronRun } from '@/lib/cron';
import { money, parseBankEmail, type BankRow } from '@/lib/finance';
import { importRows, loadFinConfig, mailFinance } from '@/lib/finance-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Fio API (FIN-005, zdarma): jen když je nastaven FIO_API_TOKEN a FIO_ACCOUNT_ID (id účtu v modulu). */
async function syncFio(): Promise<number> {
  const token = process.env.FIO_API_TOKEN;
  const account = process.env.FIO_ACCOUNT_ID;
  if (!token || !account) return 0;
  const today = todayPrague();
  const res = await fetch(`https://fioapi.fio.cz/v1/rest/periods/${encodeURIComponent(token)}/${addDays(today, -7)}/${today}/transactions.json`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`fio_${res.status}`);
  const json = (await res.json()) as { accountStatement?: { transactionList?: { transaction?: Record<string, { value: unknown } | null>[] } } };
  const rows: BankRow[] = (json.accountStatement?.transactionList?.transaction ?? []).map((t) => {
    const v = (column: string) => String(t[column]?.value ?? '');
    return { date: v('column0').slice(0, 10), amount: Number(v('column1')), vs: v('column5').replace(/^0+/, '').slice(0, 10), counterparty: v('column10').slice(0, 160), account: [v('column2'), v('column3')].filter(Boolean).join('/'), message: v('column16').slice(0, 500), externalId: v('column22') };
  });
  return (await importRows(rows.filter((r) => r.date && r.amount && r.externalId), account, 'fio', null)).added;
}

/** Bankovní e-maily přes IMAP (FIN-004): jen s FIN_IMAP_* v prostředí; bere jen nepřečtené od FIN_IMAP_SENDER. */
async function syncImap(): Promise<number> {
  const { FIN_IMAP_HOST: host, FIN_IMAP_USER: user, FIN_IMAP_PASS: pass, FIN_IMAP_ACCOUNT_ID: account, FIN_IMAP_SENDER: sender } = process.env;
  // Bez odesílatele se nezpracuje nic: jinak by šlo poslat falešné oznámení o platbě.
  if (!host || !user || !pass || !account || !sender) return 0;
  const client = new ImapFlow({ host, port: Number(process.env.FIN_IMAP_PORT || 993), secure: true, auth: { user, pass }, logger: false });
  await client.connect();
  const lock = await client.getMailboxLock('INBOX');
  const rows: BankRow[] = [];
  const seen: number[] = [];
  try {
    for await (const message of client.fetch({ seen: false, from: sender }, { uid: true, envelope: true, source: { maxLength: 100_000 } })) {
      const raw = message.source?.toString('utf8') ?? '';
      const body = raw.slice(raw.search(/\r?\n\r?\n/));
      const decoded = /content-transfer-encoding:\s*base64/i.test(raw)
        ? Buffer.from(body.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64').toString('utf8')
        : Buffer.from(body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
      const row = parseBankEmail(decoded, new Date(message.envelope?.date ?? Date.now()).toISOString(), message.envelope?.messageId ?? String(message.uid));
      if (row) {
        rows.push(row);
        seen.push(message.uid);
      }
    }
    const added = rows.length ? (await importRows(rows, account, 'email', null)).added : 0;
    if (seen.length) await client.messageFlagsAdd(seen, ['\\Seen'], { uid: true });
    return added;
  } finally {
    lock.release();
    await client.logout();
  }
}

/** Denně (FIN-004/005/014/015/032): stažení pohybů a upomínky splatnosti. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const result: Record<string, number | string> = { fio: 0, imap: 0, reminders: 0, payables: 0, recurring: 0 };
  let failed = false;
  // Výpadek banky nesmí zastavit upomínky.
  for (const [key, run] of [['fio', syncFio], ['imap', syncImap]] as const) {
    try {
      result[key] = await run();
    } catch (error) {
      console.error(`[cron/finance] ${key}:`, error instanceof Error ? error.message : error);
      result[key] = 'error';
      failed = true;
    }
  }
  try {
    const db = getServerSupabase();
    const today = todayPrague();
    const { treasurer_emails } = await loadFinConfig();
    const [issued, received, recurring] = await Promise.all([
      db.from('fin_invoices').select('id, number, party_email, amount, due_on, vs, reminded_at').eq('direction', 'issued').eq('status', 'open').lt('due_on', today),
      db.from('fin_invoices').select('id, number, amount, due_on, reminded_at').eq('direction', 'received').eq('status', 'open').lte('due_on', addDays(today, 3)),
      db.from('fin_recurring').select('*').lte('next_due', addDays(today, 14)).is('reminded_on', null),
    ]);
    for (const r of [issued, received, recurring]) if (r.error) throw r.error;
    const stale = (at: unknown, days: number) => !at || Date.now() - Date.parse(at as string) > days * 86_400_000;
    const mark = async (table: string, id: unknown, patch: Record<string, unknown>) => {
      const { error } = await db.from(table).update(patch).eq('id', id);
      if (error) throw error;
    };
    for (const i of issued.data ?? []) {
      if (!i.party_email || !stale(i.reminded_at, 14)) continue;
      if (await mailFinance([i.party_email as string], 'reminder', { number: i.number, amount: money(Number(i.amount)), due: i.due_on, vs: i.vs })) {
        await mark('fin_invoices', i.id, { reminded_at: new Date().toISOString() });
        result.reminders = Number(result.reminders) + 1;
      }
    }
    for (const i of received.data ?? []) {
      if (!stale(i.reminded_at, 7)) continue;
      if (await mailFinance(treasurer_emails, 'payable', { what: `faktura ${i.number}`, amount: money(Number(i.amount)), due: i.due_on })) {
        await mark('fin_invoices', i.id, { reminded_at: new Date().toISOString() });
        result.payables = Number(result.payables) + 1;
      }
    }
    for (const r of recurring.data ?? []) {
      if (await mailFinance(treasurer_emails, 'recurring', { name: r.name, amount: money(Number(r.amount)), due: r.next_due })) {
        await mark('fin_recurring', r.id, { reminded_on: today });
        result.recurring = Number(result.recurring) + 1;
      }
    }
  } catch (error) {
    console.error('[cron/finance]', error instanceof Error ? error.message : error);
    failed = true;
  }
  await recordCronRun('finance', !failed, result);
  return failed ? jsonError('server_error', 500) : NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
}
