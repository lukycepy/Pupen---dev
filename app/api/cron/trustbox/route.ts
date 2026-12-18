import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { acquireCronLock, cronAuthorized, recordCronRun } from '@/lib/cron';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { getServerSupabase } from '@/lib/supabase-server';
import { TRUSTBOX_REMINDER_HOURS, TRUSTBOX_RESOLVED_RETENTION_DAYS, TRUSTBOX_UNVERIFIED_HOURS } from '@/lib/trustbox';
import { notifyHandlers, purgeReports } from '@/lib/trustbox-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Schránka důvěry (spouštět každou hodinu s `Authorization: Bearer $CRON_SECRET`):
 *  1. smaže neověřené podněty starší 24 h (kód z e-mailu nikdo neotevřel),
 *  2. AUT-044: upozorní řešitele na podnět, na který 48 h nikdo nereagoval (jednou, dokud nepřijde nová zpráva),
 *  3. smaže vyřešené podněty 180 dní po vyřešení.
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const supabase = getServerSupabase();
  const now = Date.now();
  const result = { purged_unverified: 0, reminded: 0, purged_resolved: 0 };
  try {
    const { data: stale, error: staleError } = await supabase
      .from('trustbox_reports')
      .select('id')
      .eq('status', 'unverified')
      .lt('created_at', new Date(now - TRUSTBOX_UNVERIFIED_HOURS * 3600_000).toISOString());
    if (staleError) throw staleError;
    result.purged_unverified = await purgeReports((stale ?? []).map((r) => r.id as string));

    const { data: open, error: openError } = await supabase
      .from('trustbox_reports')
      .select('id, label, last_reporter_at, last_staff_at, reminded_at')
      .in('status', ['new', 'in_progress'])
      .lt('last_reporter_at', new Date(now - TRUSTBOX_REMINDER_HOURS * 3600_000).toISOString())
      .is('reminded_at', null);
    if (openError) throw openError;
    const unanswered = (open ?? []).filter((r) => !r.last_staff_at || String(r.last_staff_at) < String(r.last_reporter_at));
    if (unanswered.length) {
      const t = (await getDictionary('cs')).trustboxEmails;
      await notifyHandlers(t.reminderSubject, fmt(t.reminderText, { count: unanswered.length, labels: unanswered.map((r) => r.label).join(', ') }));
      const { error } = await supabase.from('trustbox_reports').update({ reminded_at: new Date().toISOString() }).in('id', unanswered.map((r) => r.id as string));
      if (error) throw error;
      result.reminded = unanswered.length;
    }

    const { data: resolved, error: resolvedError } = await supabase
      .from('trustbox_reports')
      .select('id')
      .eq('status', 'resolved')
      .lt('resolved_at', new Date(now - TRUSTBOX_RESOLVED_RETENTION_DAYS * 86_400_000).toISOString());
    if (resolvedError) throw resolvedError;
    result.purged_resolved = await purgeReports((resolved ?? []).map((r) => r.id as string));

    if (result.purged_unverified || result.reminded || result.purged_resolved) await logSystemAction({ action: 'trustbox.cron', targetType: 'retention', details: result });
    await recordCronRun('trustbox', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/trustbox]', error instanceof Error ? error.message : 'error');
    await recordCronRun('trustbox', false, result);
    return jsonError('server_error', 500);
  }
}
