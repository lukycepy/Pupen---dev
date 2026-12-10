import { createHash } from 'node:crypto';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { getServerSupabase } from '@/lib/supabase-server';
import { getPaymentSettings } from '@/lib/payments/settings';
import { runBankMatching, type BankMatchingResult } from '@/lib/bank-transactions/matching';
import { isAllowedSender, isAuthenticatedSender, parseBankNotification } from '@/lib/bank-transactions/notification-parser';

/**
 * Stahování bankovních avíz přes IMAP (#357).
 *
 * Bezpečnost:
 *  - přihlašovací údaje jen z `email_settings` (service role), TLS s ověřením certifikátu,
 *  - čtou se jen e-maily od povolených odesílatelů (`payment_settings.bank_imap_senders`),
 *  - podvržená avíza se odmítají: vyžaduje se DKIM/DMARC pass z hlavičky Authentication-Results
 *    přidané naším MTA (rspamd v mailcow),
 *  - velikost zprávy max. 512 kB, max. 200 zpráv na běh, přílohy se nezpracovávají,
 *  - deduplikace podle Message-ID (bank_email_imports) + provider_tx_id v bank_transactions
 *    + měkká kontrola duplicity proti jiným zdrojům (Fio API/webhook).
 */

export const IMAP_PROVIDER_ID = 'imap';
const MAX_MESSAGES_PER_RUN = 200;
const MAX_MESSAGE_BYTES = 512 * 1024;

export type ImapSyncTrigger = 'cron' | 'manual';

export type ImapSyncResult = {
  ok: boolean;
  runId: string | null;
  skipped?: 'DISABLED' | 'NOT_CONFIGURED' | 'ALREADY_RUNNING';
  scanned: number;
  candidates: number;
  imported: number;
  duplicates: number;
  ignored: number;
  unparsed: number;
  failed: number;
  matching: BankMatchingResult | null;
  error?: string;
};

type ImapCreds = { host: string; port: number; secure: boolean; user: string; pass: string };

function sha256(input: string) {
  return createHash('sha256').update(input).digest('hex');
}

function errMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return String((error as { message?: unknown })?.message || error || 'Error');
}

async function loadImapCreds(): Promise<ImapCreds | null> {
  const supabase = getServerSupabase();
  const res = await supabase.from('email_settings').select('imap_host, imap_port, imap_user, imap_pass, imap_secure').order('id', { ascending: true }).limit(1).maybeSingle();
  if (res.error || !res.data) return null;
  const r = res.data as Record<string, unknown>;
  const host = String(r.imap_host || '').trim();
  const user = String(r.imap_user || '').trim();
  const pass = String(r.imap_pass || '');
  if (!host || !user || !pass) return null;
  const port = Number(r.imap_port || 993) || 993;
  return { host, port, secure: r.imap_secure === false ? false : port === 993 || r.imap_secure === true, user, pass };
}

/** Jednoduchý zámek proti souběžným během (cron + ruční tlačítko). */
async function hasRunningRun() {
  const supabase = getServerSupabase();
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const res = await supabase
    .from('bank_transactions_runs')
    .select('id')
    .eq('provider', IMAP_PROVIDER_ID)
    .eq('status', 'running')
    .gte('started_at', since)
    .limit(1);
  return !!res.data?.length;
}

export async function runImapBankSync(opts: { trigger: ImapSyncTrigger; actorEmail?: string | null; req?: Request | null; force?: boolean }): Promise<ImapSyncResult> {
  const supabase = getServerSupabase();
  const settings = await getPaymentSettings({ fresh: true });
  const empty: ImapSyncResult = { ok: true, runId: null, scanned: 0, candidates: 0, imported: 0, duplicates: 0, ignored: 0, unparsed: 0, failed: 0, matching: null };

  if (!settings.bankImap.enabled && !opts.force) return { ...empty, skipped: 'DISABLED' };
  const creds = await loadImapCreds();
  if (!creds || !settings.bankImap.senders.length) return { ...empty, ok: false, skipped: 'NOT_CONFIGURED' };
  if (await hasRunningRun()) return { ...empty, skipped: 'ALREADY_RUNNING' };

  const since = new Date(Date.now() - settings.bankImap.lookbackDays * 86400_000);
  const runRes = await supabase
    .from('bank_transactions_runs')
    .insert([
      {
        provider: IMAP_PROVIDER_ID,
        status: 'running',
        started_at: new Date().toISOString(),
        meta: { trigger: opts.trigger, actor: opts.actorEmail || null, folder: settings.bankImap.folder, since: since.toISOString(), host: creds.host },
      },
    ])
    .select('id')
    .single();
  if (runRes.error) return { ...empty, ok: false, error: runRes.error.message };
  const runId = String(runRes.data.id);

  const stats = { scanned: 0, candidates: 0, imported: 0, duplicates: 0, ignored: 0, unparsed: 0, failed: 0 };
  const client = new ImapFlow({
    host: creds.host,
    port: creds.port,
    secure: creds.secure,
    auth: { user: creds.user, pass: creds.pass },
    logger: false,
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    socketTimeout: 60_000,
  });

  const logImport = async (row: Record<string, unknown>) => {
    const ins = await supabase.from('bank_email_imports').insert([{ run_id: runId, mailbox: settings.bankImap.folder, ...row }]);
    // 23505 = Message-ID už zpracované souběžným během – v pořádku
    if (ins.error && String((ins.error as { code?: string }).code) !== '23505') throw ins.error;
  };

  let fatal: string | null = null;
  try {
    await client.connect();
    const lock = await client.getMailboxLock(settings.bankImap.folder);
    try {
      const mailbox = client.mailbox;
      const uidValidity = mailbox && typeof mailbox === 'object' ? Number(mailbox.uidValidity || 0) || null : null;
      const found = await client.search({ since }, { uid: true });
      const uids = Array.isArray(found) ? found.slice(-MAX_MESSAGES_PER_RUN * 5) : [];
      stats.scanned = uids.length;

      // 1) jen obálky → filtr odesílatelů (bez stahování těl cizích e-mailů)
      const wanted: Array<{ uid: number; from: string; size: number }> = [];
      if (uids.length) {
        for await (const msg of client.fetch(uids, { uid: true, envelope: true, size: true }, { uid: true })) {
          const from = String(msg.envelope?.from?.[0]?.address || '').toLowerCase();
          if (isAllowedSender(from, settings.bankImap.senders)) wanted.push({ uid: msg.uid, from, size: Number(msg.size || 0) });
        }
      }
      const batch = wanted.slice(-MAX_MESSAGES_PER_RUN);
      stats.candidates = batch.length;

      // 2) přeskočit již zpracované (podle UID + UIDVALIDITY), zbytek stáhnout
      let known = new Set<number>();
      if (batch.length && uidValidity) {
        const k = await supabase
          .from('bank_email_imports')
          .select('uid')
          .eq('mailbox', settings.bankImap.folder)
          .eq('uid_validity', uidValidity)
          .neq('status', 'error')
          .in('uid', batch.map((b) => b.uid));
        known = new Set(((k.data || []) as Array<{ uid: number }>).map((r) => Number(r.uid)));
      }
      const toFetch = batch.filter((b) => !known.has(b.uid) && b.size <= MAX_MESSAGE_BYTES);
      stats.duplicates += batch.length - toFetch.length;

      const sources: Array<{ uid: number; from: string; source: Buffer }> = [];
      if (toFetch.length) {
        for await (const msg of client.fetch(toFetch.map((b) => b.uid), { uid: true, source: true }, { uid: true })) {
          const meta = toFetch.find((b) => b.uid === msg.uid);
          if (meta && msg.source) sources.push({ uid: msg.uid, from: meta.from, source: msg.source });
        }
      }

      const processedUids: number[] = [];
      for (const item of sources) {
        try {
          const parsed = await simpleParser(item.source, { skipHtmlToText: false, skipTextToHtml: true, skipImageLinks: true });
          const messageId = String(parsed.messageId || '').trim() || `uid:${uidValidity}:${item.uid}:${sha256(item.source.toString('utf8')).slice(0, 24)}`;
          const subject = String(parsed.subject || '').slice(0, 300);
          const receivedAt = parsed.date ? parsed.date.toISOString() : null;
          const base = { uid_validity: uidValidity, uid: item.uid, message_id: messageId.slice(0, 500), from_address: item.from, subject, received_at: receivedAt };

          const dup = await supabase.from('bank_email_imports').select('id').eq('message_id', base.message_id).maybeSingle();
          if (dup.data) {
            stats.duplicates += 1;
            processedUids.push(item.uid);
            continue;
          }

          const authHeaders = ([] as string[]).concat(
            ...parsed.headerLines.filter((h) => h.key === 'authentication-results' || h.key === 'arc-authentication-results').map((h) => h.line),
          );
          if (!isAuthenticatedSender(authHeaders, item.from)) {
            stats.ignored += 1;
            await logImport({ ...base, status: 'ignored', error: 'SENDER_NOT_AUTHENTICATED' });
            continue;
          }

          const text = parsed.text || (typeof parsed.html === 'string' ? parsed.html : '');
          const result = parseBankNotification({ text, from: item.from, subject });
          if (!result.ok) {
            const isUnparsed = result.reason === 'NO_AMOUNT';
            if (isUnparsed) stats.unparsed += 1;
            else stats.ignored += 1;
            await logImport({ ...base, parser: result.parser, status: isUnparsed ? 'unparsed' : 'ignored', error: result.reason });
            if (isUnparsed) {
              // Inbox triage: nerozpoznané avízo k ruční kontrole ve zprávách (tagy bank/imap).
              await supabase.from('messages').insert([
                {
                  name: 'Bankovní avízo (IMAP)',
                  email: item.from,
                  subject: `[Nerozpoznané avízo] ${subject}`.slice(0, 300),
                  message: text.slice(0, 4000) || '(prázdné tělo)',
                  status: 'open',
                  tags: ['bank', 'imap', 'unparsed'],
                },
              ]);
            }
            processedUids.push(item.uid);
            continue;
          }

          const bookedAt = result.bookedAt || receivedAt || new Date().toISOString();
          const providerTxId = result.bankReference ? `${result.parser}:${result.bankReference}` : `msg:${sha256(messageId).slice(0, 40)}`;

          // Měkká deduplikace proti jiným zdrojům (Fio API/webhook): stejná částka + VS ±2 dny.
          let crossDuplicateId: string | null = null;
          if (result.vs) {
            const from = new Date(new Date(bookedAt).getTime() - 2 * 86400_000).toISOString();
            const to = new Date(new Date(bookedAt).getTime() + 2 * 86400_000).toISOString();
            const cross = await supabase
              .from('bank_transactions')
              .select('id')
              .neq('provider', IMAP_PROVIDER_ID)
              .eq('vs', result.vs)
              .eq('amount', result.amount)
              .gte('booked_at', from)
              .lte('booked_at', to)
              .limit(1);
            crossDuplicateId = cross.data?.[0]?.id ? String(cross.data[0].id) : null;
          }
          const same = await supabase.from('bank_transactions').select('id').eq('provider', IMAP_PROVIDER_ID).eq('provider_tx_id', providerTxId).maybeSingle();
          const existingId = (same.data?.id ? String(same.data.id) : null) || crossDuplicateId;
          if (existingId) {
            stats.duplicates += 1;
            await logImport({ ...base, parser: result.parser, status: 'duplicate', bank_transaction_id: existingId, amount: result.amount, currency: 'CZK', vs: result.vs });
            processedUids.push(item.uid);
            continue;
          }

          const ins = await supabase
            .from('bank_transactions')
            .insert([
              {
                provider: IMAP_PROVIDER_ID,
                provider_tx_id: providerTxId,
                booked_at: bookedAt,
                amount: result.amount,
                currency: 'CZK',
                account_iban: settings.iban,
                counterparty_iban: result.counterpartyAccount,
                counterparty_name: result.counterpartyName,
                vs: result.vs,
                ks: result.ks,
                ss: result.ss,
                message: result.message,
                raw: { source: 'imap', parser: result.parser, message_id: messageId, from: item.from, subject, run_id: runId },
                updated_at: new Date().toISOString(),
              },
            ])
            .select('id')
            .single();
          if (ins.error) throw ins.error;
          stats.imported += 1;
          await logImport({ ...base, parser: result.parser, status: 'imported', bank_transaction_id: ins.data.id, amount: result.amount, currency: 'CZK', vs: result.vs });
          processedUids.push(item.uid);
        } catch (error) {
          stats.failed += 1;
          await supabase
            .from('bank_email_imports')
            .insert([
              {
                run_id: runId,
                mailbox: settings.bankImap.folder,
                uid_validity: uidValidity,
                uid: item.uid,
                message_id: `error:${uidValidity}:${item.uid}:${Date.now()}`,
                from_address: item.from,
                status: 'error',
                error: errMessage(error).slice(0, 500),
              },
            ])
            .then(() => undefined, () => undefined);
        }
      }

      if (settings.bankImap.markSeen && processedUids.length) {
        await client.messageFlagsAdd(processedUids, ['\\Seen'], { uid: true }).catch(() => undefined);
      }
    } finally {
      lock.release();
    }
  } catch (error) {
    fatal = errMessage(error);
  } finally {
    await client.logout().catch(() => client.close());
  }

  let matching: BankMatchingResult | null = null;
  if (!fatal && stats.imported > 0) {
    matching = await runBankMatching({ req: opts.req ?? null, limit: 200 });
  }

  await supabase
    .from('bank_transactions_runs')
    .update({
      status: fatal ? 'error' : 'success',
      finished_at: new Date().toISOString(),
      fetched_count: stats.candidates,
      upserted_count: stats.imported,
      skipped_count: stats.duplicates + stats.ignored + stats.unparsed,
      error: fatal,
      meta: {
        trigger: opts.trigger,
        actor: opts.actorEmail || null,
        folder: settings.bankImap.folder,
        since: since.toISOString(),
        host: creds.host,
        stats,
        matching: matching ? { ok: matching.ok, matched: matching.matched, membershipMatched: matching.membershipMatched, errors: matching.errors.length } : null,
      },
    })
    .eq('id', runId);

  return { ok: !fatal, runId, ...stats, matching, ...(fatal ? { error: fatal } : {}) };
}
