import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { rateLimit } from '@/lib/rate-limit';
import { runImapBankSync } from '@/lib/bank-transactions/imap-sync';
import { runBankMatching } from '@/lib/bank-transactions/matching';
import { getPaymentSettings } from '@/lib/payments/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message || 'Error');
  const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
  return NextResponse.json({ error: message }, { status });
}

/** GET – běhy importu, log zpracovaných avíz a poslední bankovní transakce (RBAC payments:view). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'payments', 'view');
    const supabase = getServerSupabase();
    const settings = await getPaymentSettings();
    const [runs, imports, txs] = await Promise.all([
      supabase
        .from('bank_transactions_runs')
        .select('id, provider, status, started_at, finished_at, fetched_count, upserted_count, skipped_count, error, meta')
        .order('started_at', { ascending: false })
        .limit(20),
      supabase
        .from('bank_email_imports')
        .select('id, created_at, from_address, subject, received_at, parser, status, amount, currency, vs, error, bank_transaction_id')
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('bank_transactions')
        .select('id, provider, booked_at, amount, currency, vs, counterparty_name, counterparty_iban, message')
        .order('booked_at', { ascending: false })
        .limit(50),
    ]);
    const txIds = (txs.data || []).map((t) => String(t.id));
    const pairedSets = await Promise.all([
      txIds.length ? supabase.from('billing_invoice_payments').select('bank_transaction_id').in('bank_transaction_id', txIds) : Promise.resolve({ data: [] }),
      txIds.length ? supabase.from('event_order_payments').select('bank_transaction_id').in('bank_transaction_id', txIds) : Promise.resolve({ data: [] }),
      txIds.length ? supabase.from('membership_fee_requests').select('bank_transaction_id').in('bank_transaction_id', txIds) : Promise.resolve({ data: [] }),
    ]);
    const paired = new Set<string>();
    for (const set of pairedSets) for (const r of ((set as { data?: unknown[] | null }).data || []) as Array<{ bank_transaction_id?: string | null }>) if (r.bank_transaction_id) paired.add(String(r.bank_transaction_id));

    return NextResponse.json({
      ok: true,
      imap: { enabled: settings.bankImap.enabled, folder: settings.bankImap.folder, senders: settings.bankImap.senders, lookbackDays: settings.bankImap.lookbackDays },
      runs: runs.data || [],
      imports: imports.data || [],
      transactions: (txs.data || []).map((t) => ({ ...t, paired: paired.has(String(t.id)) })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** POST {action:'sync'|'match'} – ruční „Synchronizovat nyní“ / jen párování (RBAC payments:edit). */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'payments', 'edit');
    const rl = await rateLimit({ bucket: 'bank_sync_manual', key: user.id, windowMs: 60_000, max: 3 });
    if (!rl.ok) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429 });
    const body = (await req.json().catch(() => ({}))) as { action?: string };
    const action = body.action === 'match' ? 'match' : 'sync';

    const result =
      action === 'match'
        ? { action, matching: await runBankMatching({ req, limit: 300 }) }
        : { action, ...(await runImapBankSync({ trigger: 'manual', actorEmail: user.email || null, req, force: true })) };

    await writeAdminAudit({
      adminEmail: user.email,
      adminName: String(user.user_metadata?.full_name || user.email || 'admin'),
      action: action === 'match' ? 'BANK_MATCHING_MANUAL' : 'BANK_IMAP_SYNC_MANUAL',
      details: result,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return errorResponse(error);
  }
}
