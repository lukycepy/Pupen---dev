import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { acquireCronLock, cronAuthorized, inBatches, recordCronRun } from '@/lib/cron';
import { sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Přehled nových a změněných termínů pro odběratele vybraných kategorií (CAL-025, CAL-039). */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  try {
    const db = getServerSupabase();
    const settings = (await db.from('module_settings').select('visibility').eq('module_key', 'calendar').maybeSingle()).data;
    if (!settings || settings.visibility === 'hidden') return NextResponse.json({ skipped: true }, { headers: NO_STORE_HEADERS });
    const started = new Date().toISOString();
    const last = (await db.from('cron_runs').select('last_run_at').eq('job', 'calendar-notify').maybeSingle()).data?.last_run_at ?? new Date(Date.now() - 86_400_000).toISOString();
    const [changed, subs] = await Promise.all([
      db.from('calendar_entries').select('title_cs, category, audience, all_day, starts_at, start_date').gt('updated_at', last).lte('updated_at', started).limit(200),
      db.from('calendar_subscriptions').select('user_id, categories').limit(2000),
    ]);
    if (changed.error) throw changed.error;
    const entries = changed.data ?? [];
    const wanted = (subs.data ?? []).filter((s) => entries.some((e) => (s.categories as string[]).includes(e.category)));
    const people = wanted.length ? ((await db.from('profiles').select('id, email, is_member, is_active').in('id', wanted.map((s) => s.user_id))).data ?? []) : [];
    let sent = 0;
    await inBatches(wanted, 10, 1000, async (s) => {
      const p = people.find((x) => x.id === s.user_id);
      if (!p?.email || !p.is_active) return;
      // Interní položky do e-mailu nepatří; členské jen členům.
      const mine = entries.filter((e) => (s.categories as string[]).includes(e.category) && (e.audience === 'public' || (e.audience === 'members' && p.is_member)));
      if (!mine.length) return;
      const lines = mine.slice(0, 30).map((e) => `• ${e.all_day ? e.start_date : new Date(e.starts_at).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' })} ${e.title_cs}`);
      await sendMail({ to: [p.email], subject: 'Pupen: nové a změněné termíny v kalendáři', text: `${lines.join('\n')}\n\n${getPublicBaseUrl()}/cs/kalendar\n\nOdběr vypneš v členské sekci.`, retry: true });
      sent++;
    });
    await recordCronRun('calendar-notify', true, { sent, changed: entries.length });
    return NextResponse.json({ sent, changed: entries.length }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/calendar-notify]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
