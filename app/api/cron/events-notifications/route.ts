import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { acquireCronLock, cronAuthorized, inBatches, recordCronRun } from '@/lib/cron';
import { ADMIN_REGISTRATION_COLUMNS, type AdminRegistration } from '@/lib/registrations';
import { loadTicketEvent, notifyPromotions, sendFeedbackMail, sendTicketMail, type TicketEvent } from '@/lib/registrations-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Reg = AdminRegistration & { ticket_token: string };
const REG_COLUMNS = `${ADMIN_REGISTRATION_COLUMNS}, ticket_token`;
const HOUR = 3600_000;

/**
 * Automatizace akcí (spouštět každých 15 minut s `Authorization: Bearer $CRON_SECRET`):
 *  1. EVT-030 / AUT-005: připomínka 24 h a 2 h před začátkem (jen akce s reminders_enabled = true, jen potvrzení
 *     účastníci). Časové razítko se nastaví atomicky před odesláním, nikdo nedostane připomínku dvakrát.
 *  2. EVT-017 / AUT-009: zrušení nezaplacených registrací starších než payment_due_days (null = vypnuto).
 *     Uvolněné místo dostane první náhradník (DB trigger) a e-mail mu pošle notifyPromotions().
 *  2b. EVT-006: propadnutí místa náhradníkovi, který ho nepotvrdil v `confirm_hours`.
 *  2c. EVT-031: pozvánka k dotazníku zpětné vazby 24 h po akci (feedback_enabled).
 *  3. AUT-007: akce, která skončila (ends_at, jinak starts_at + 1 den), se přepne na 'finished';
 *     tím se zavřou i registrace. Koncepty a zrušené akce se nemění.
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const supabase = getServerSupabase();
  const now = Date.now();
  const result = { reminders_24h: 0, reminders_2h: 0, expired: 0, unconfirmed: 0, feedback: 0, promoted: 0, finished: 0 };
  const events = new Map<string, TicketEvent | null>();
  const eventOf = async (id: string) => {
    if (!events.has(id)) events.set(id, await loadTicketEvent(id));
    return events.get(id) ?? null;
  };

  try {
    // 1) Připomínky
    const { data: upcoming, error: upError } = await supabase
      .from('events')
      .select('id, starts_at')
      .eq('reminders_enabled', true)
      .is('deleted_at', null)
      .in('status', ['planned', 'registration_open', 'sold_out'])
      .gt('starts_at', new Date(now).toISOString())
      .lte('starts_at', new Date(now + 24 * HOUR).toISOString());
    if (upError) throw upError;
    for (const ev of upcoming ?? []) {
      const startsIn = Date.parse(ev.starts_at as string) - now;
      const column = startsIn <= 2 * HOUR ? 'reminder_2h_sent_at' : 'reminder_24h_sent_at';
      const patch: Record<string, string> = { [column]: new Date(now).toISOString() };
      // Kdo dostane 2h připomínku, už nepotřebuje tu 24h (a naopak se 24h nepošle po 2h).
      if (column === 'reminder_2h_sent_at') patch.reminder_24h_sent_at = new Date(now).toISOString();
      let query = supabase.from('event_registrations').update(patch).eq('event_id', ev.id).eq('status', 'confirmed').is('anonymized_at', null).is(column, null);
      if (column === 'reminder_24h_sent_at') query = query.is('reminder_2h_sent_at', null);
      const { data: regs, error } = await query.select(REG_COLUMNS);
      if (error) throw error;
      const event = await eventOf(ev.id as string);
      if (!event || !regs?.length) continue;
      await inBatches(regs as Reg[], 10, 1000, (r) => sendTicketMail('reminder', r, event));
      if (column === 'reminder_2h_sent_at') result.reminders_2h += regs.length;
      else result.reminders_24h += regs.length;
    }

    // 2) Nezaplacené registrace po splatnosti
    const { data: dueEvents, error: dueError } = await supabase.from('events').select('id, payment_due_days').not('payment_due_days', 'is', null).is('deleted_at', null);
    if (dueError) throw dueError;
    for (const ev of dueEvents ?? []) {
      const cutoff = new Date(now - Number(ev.payment_due_days) * 24 * HOUR).toISOString();
      const { data: regs, error } = await supabase
        .from('event_registrations')
        .update({ status: 'cancelled', cancelled_at: new Date(now).toISOString() })
        .eq('event_id', ev.id)
        .eq('status', 'pending_payment')
        .eq('payment_status', 'unpaid')
        .lt('created_at', cutoff)
        .select(REG_COLUMNS);
      if (error) throw error;
      if (!regs?.length) continue;
      result.expired += regs.length;
      const event = await eventOf(ev.id as string);
      if (event) await inBatches(regs as Reg[], 10, 1000, (r) => sendTicketMail('expired', r, event));
      result.promoted += await notifyPromotions(ev.id as string);
      await logSystemAction({ action: 'event_registration.auto_cancelled_unpaid', targetType: 'event', targetId: ev.id as string, details: { count: regs.length, due_days: ev.payment_due_days } });
    }

    // 2b) EVT-006: náhradník, který nepotvrdil uvolněné místo včas (a nezaplatil), o ně přijde; místo dostane další.
    const { data: lapsed, error: lapsedError } = await supabase
      .from('event_registrations')
      .update({ status: 'cancelled', cancelled_at: new Date(now).toISOString(), notify_promotion: false })
      .in('status', ['confirmed', 'pending_payment'])
      .neq('payment_status', 'paid')
      .is('confirmed_at', null)
      .is('checked_in_at', null)
      .not('confirm_by', 'is', null)
      .lt('confirm_by', new Date(now).toISOString())
      .select(`${REG_COLUMNS}, event_id`);
    if (lapsedError) throw lapsedError;
    const lapsedByEvent = new Map<string, Reg[]>();
    for (const r of (lapsed ?? []) as (Reg & { event_id: string })[]) lapsedByEvent.set(r.event_id, [...(lapsedByEvent.get(r.event_id) ?? []), r]);
    for (const [eventId, regs] of lapsedByEvent) {
      result.unconfirmed += regs.length;
      const event = await eventOf(eventId);
      if (event) await inBatches(regs, 10, 1000, (r) => sendTicketMail('expired', r, event));
      result.promoted += await notifyPromotions(eventId);
      await logSystemAction({ action: 'event_registration.auto_cancelled_unconfirmed', targetType: 'event', targetId: eventId, details: { count: regs.length } });
    }

    // 2c) EVT-031: dotazník zpětné vazby 24 h po skončení akce (jen feedback_enabled, jen týden zpětně, jednou).
    const { data: ended, error: endedError } = await supabase
      .from('events')
      .select('id, starts_at, ends_at')
      .eq('feedback_enabled', true)
      .is('deleted_at', null)
      .neq('status', 'cancelled')
      .gt('starts_at', new Date(now - 14 * 24 * HOUR).toISOString())
      .lt('starts_at', new Date(now - 24 * HOUR).toISOString());
    if (endedError) throw endedError;
    for (const ev of ended ?? []) {
      const end = Date.parse((ev.ends_at as string | null) ?? (ev.starts_at as string));
      if (!(end <= now - 24 * HOUR && end > now - 8 * 24 * HOUR)) continue;
      // Kdo byl odbaven, dostane pozvánku; když se check-in nepoužíval, všichni potvrzení.
      const { count, error: countError } = await supabase.from('event_registrations').select('id', { count: 'exact', head: true }).eq('event_id', ev.id).not('checked_in_at', 'is', null);
      if (countError) throw countError;
      let query = supabase.from('event_registrations').update({ feedback_sent_at: new Date(now).toISOString() }).eq('event_id', ev.id).eq('status', 'confirmed').is('anonymized_at', null).is('feedback_sent_at', null);
      if ((count ?? 0) > 0) query = query.not('checked_in_at', 'is', null);
      const { data: regs, error } = await query.select(REG_COLUMNS);
      if (error) throw error;
      const event = await eventOf(ev.id as string);
      if (!event || !regs?.length) continue;
      await inBatches(regs as Reg[], 10, 1000, (r) => sendFeedbackMail(r, event));
      result.feedback += regs.length;
      await logSystemAction({ action: 'event_registration.feedback_invited', targetType: 'event', targetId: ev.id as string, details: { count: regs.length } });
    }

    // 3) Proběhlé akce → finished
    const { data: running, error: runError } = await supabase
      .from('events')
      .select('id, starts_at, ends_at')
      .is('deleted_at', null)
      .in('status', ['planned', 'registration_open', 'sold_out'])
      .lt('starts_at', new Date(now).toISOString());
    if (runError) throw runError;
    const finishedIds = (running ?? [])
      .filter((e) => (e.ends_at ? Date.parse(e.ends_at as string) : Date.parse(e.starts_at as string) + 24 * HOUR) < now)
      .map((e) => e.id as string);
    if (finishedIds.length) {
      const { error } = await supabase.from('events').update({ status: 'finished' }).in('id', finishedIds);
      if (error) throw error;
      result.finished = finishedIds.length;
      await logSystemAction({ action: 'event.auto_finished', targetType: 'event', details: { ids: finishedIds } });
    }

    if (result.reminders_24h || result.reminders_2h) {
      await logSystemAction({ action: 'event_registration.reminders_sent', targetType: 'event', details: { h24: result.reminders_24h, h2: result.reminders_2h } });
    }
    await recordCronRun('events-notifications', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/events-notifications]', error instanceof Error ? error.message : error);
    await recordCronRun('events-notifications', false, { ...result, error: 'server_error' });
    return jsonError('server_error', 500);
  }
}
