import { openField } from '@/lib/field-crypto';
import { authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { buildSepaXml, toIban } from '@/lib/finance';
import { FIN_BUCKET, loadFinConfig } from '@/lib/finance-server';
import { csvCell } from '@/lib/inventory';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildZip } from '@/lib/zip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEAD = ['Datum', 'Doklad', 'Částka', 'Účet', 'Činnost', 'Kategorie', 'Popis', 'Protistrana', 'Protiúčet', 'VS', 'Projekt', 'Zdroj'];

const file = (body: BodyInit, type: string, name: string) => new Response(body, { headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } });

/** CSV pro účetní programy (FIN-038), ZIP s doklady pro uzávěrku (FIN-017) a příkaz SEPA (FIN-009). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'finance', 'view');
    const url = new URL(req.url);
    const type = url.searchParams.get('type');
    const db = getServerSupabase();

    if (type === 'sepa') {
      const account = await db.from('fin_accounts').select('iban, account_number').eq('id', url.searchParams.get('account') ?? '').maybeSingle();
      const debtor = toIban((account.data?.iban || account.data?.account_number || '') as string);
      if (!debtor) return jsonError('invalid_account', 400);
      const [claims, invoices] = await Promise.all([
        db.from('fin_reimbursements').select('id, claimant_name, account_number, amount, note').eq('status', 'approved'),
        db.from('fin_invoices').select('id, party_name, party_account, amount, vs, number').eq('direction', 'received').eq('status', 'open'),
      ]);
      if (claims.error) throw claims.error;
      if (invoices.error) throw invoices.error;
      const payments = [
        ...claims.data.map((c) => ({ id: c.id as string, name: c.claimant_name as string, iban: toIban(openField(c.account_number as string)), amount: Number(c.amount), vs: '', note: c.note as string })),
        ...invoices.data.map((i) => ({ id: i.id as string, name: i.party_name as string, iban: toIban(i.party_account as string), amount: Number(i.amount), vs: i.vs as string, note: `Faktura ${i.number}` })),
      ].filter((p): p is typeof p & { iban: string } => !!p.iban);
      if (!payments.length) return jsonError('nothing_to_pay', 400);
      await logAdminAction(ctx, { action: 'finance.export', targetType: 'finance', targetId: 'sepa', details: { count: payments.length } });
      return file(buildSepaXml({ name: (await loadFinConfig()).creditor_name, iban: debtor }, payments, new Date()), 'application/xml; charset=utf-8', 'prikaz.xml');
    }

    const period = url.searchParams.get('period') ?? '';
    if (!/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(period) || (type !== 'csv' && type !== 'zip')) return jsonError('invalid_input', 400);
    const from = period.length === 4 ? `${period}-01-01` : `${period}-01`;
    const end = new Date(`${from}T00:00:00Z`);
    if (period.length === 4) end.setUTCFullYear(end.getUTCFullYear() + 1);
    else end.setUTCMonth(end.getUTCMonth() + 1);
    const [txs, accounts] = await Promise.all([
      db.from('fin_transactions').select('*').gte('booked_on', from).lt('booked_on', end.toISOString().slice(0, 10)).order('booked_on').limit(10000),
      db.from('fin_accounts').select('id, name'),
    ]);
    if (txs.error) throw txs.error;
    if (accounts.error) throw accounts.error;
    const names = new Map(accounts.data.map((a) => [a.id as string, a.name as string]));
    const csv = '﻿' + [HEAD.join(';'), ...txs.data.map((t) => [t.booked_on, t.doc_number, String(t.amount).replace('.', ','), names.get(t.account_id) ?? '', t.activity, t.category, t.description, t.counterparty, t.counterparty_account, t.vs, t.project, t.source].map((v, i) => (i === 2 ? v : csvCell(v))).join(';'))].join('\r\n');
    await logAdminAction(ctx, { action: 'finance.export', targetType: 'finance', targetId: type, details: { period, count: txs.data.length } });
    if (type === 'csv') return file(csv, 'text/csv; charset=utf-8', `pohyby-${period}.csv`);

    const paths = txs.data.flatMap((t) => (t.attachments as string[]).map((path, i) => ({ path, name: `doklady/${t.booked_on}_${t.doc_number || (t.id as string).slice(0, 8)}_${i + 1}.${path.split('.').pop()}` }))).slice(0, 500);
    const files = [{ name: `pohyby-${period}.csv`, data: Buffer.from(csv, 'utf8') }];
    let total = 0;
    for (const p of paths) {
      const res = await db.storage.from(FIN_BUCKET).download(p.path);
      if (res.error) throw res.error;
      const data = Buffer.from(await res.data.arrayBuffer());
      total += data.length;
      if (total > 200_000_000) return jsonError('file_too_large', 413);
      files.push({ name: p.name, data });
    }
    return file(new Uint8Array(buildZip(files)), 'application/zip', `uzaverka-${period}.zip`);
  } catch (error) {
    return authErrorResponse(error, 'admin/finance/export');
  }
}
