import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { createNotifications } from '@/lib/notifications/server';
import { sendPushToUsers } from '@/lib/push/send';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ShiftRow = { id: string; title: string | null; starts_at: string; ends_at: string | null; role: string | null; event_id: string | null; events: { title: string | null } | null };
type AssignmentRow = { id: string; shift_id: string; user_id: string };

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague', weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Cron (např. každou hodinu): připomene přiřazené směny začínající v následujících `hours` hodinách (výchozí 24).
 * In-app notifikace + Web Push (když je VAPID nastavený). Každé přiřazení se připomene jen jednou (reminder_sent_at).
 * ?dryRun=true jen spočítá, komu by šla připomínka.
 */
export async function GET(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const url = new URL(req.url);
  const hours = Math.min(Math.max(Number(url.searchParams.get('hours') || 24) || 24, 1), 72);
  const dryRun = url.searchParams.get('dryRun') === 'true';
  try {
    const sb = getServerSupabase();
    const now = new Date();
    const until = new Date(now.getTime() + hours * 3_600_000);
    const shiftsRes = await sb
      .from('event_shifts')
      .select('id, title, starts_at, ends_at, role, event_id, events(title)')
      .gte('starts_at', now.toISOString())
      .lte('starts_at', until.toISOString())
      .order('starts_at')
      .limit(500);
    if (shiftsRes.error) throw shiftsRes.error;
    const shifts = (shiftsRes.data || []) as unknown as ShiftRow[];
    if (!shifts.length) return NextResponse.json({ ok: true, shifts: 0, reminded: 0 });

    const byId = new Map(shifts.map((s) => [s.id, s]));
    const asgRes = await sb
      .from('event_shift_assignments')
      .select('id, shift_id, user_id')
      .in('shift_id', [...byId.keys()])
      .eq('status', 'assigned')
      .is('reminder_sent_at', null)
      .limit(5000);
    if (asgRes.error) throw asgRes.error;
    const assignments = (asgRes.data || []) as AssignmentRow[];
    if (dryRun) return NextResponse.json({ ok: true, dryRun: true, shifts: shifts.length, reminded: assignments.length });

    let reminded = 0;
    let pushed = 0;
    for (const a of assignments) {
      const s = byId.get(a.shift_id);
      if (!s) continue;
      // Nejdřív označit (jen dosud nepřipomenuté), aby souběžný běh nepřipomínal dvakrát.
      const mark = await sb
        .from('event_shift_assignments')
        .update({ reminder_sent_at: new Date().toISOString() })
        .eq('id', a.id)
        .is('reminder_sent_at', null)
        .select('id');
      if (mark.error || !mark.data?.length) continue;
      const what = [s.title, s.events?.title].filter(Boolean).join(' · ') || 'Směna';
      const endTime = s.ends_at ? new Date(s.ends_at).toLocaleTimeString('cs-CZ', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit' }) : '';
      const body = `${fmt(s.starts_at)}${endTime ? ` – ${endTime}` : ''}${s.role ? ` · ${s.role}` : ''}`;
      await createNotifications([
        { userId: a.user_id, type: 'event_reminder', title: `Připomínka směny: ${what}`, body, linkUrl: '/cs/clen#shifts', dedupeKey: `shift_reminder:${a.id}` },
      ]);
      const push = await sendPushToUsers([a.user_id], { title: `Směna: ${what}`, body, url: '/cs/clen#shifts', tag: `shift-${a.id}` });
      pushed += push.sent;
      reminded += 1;
    }
    return NextResponse.json({ ok: true, shifts: shifts.length, reminded, pushed });
  } catch (e) {
    console.error('[cron:shift-reminders]', e instanceof Error ? e.message : String((e as { message?: unknown })?.message || e));
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
