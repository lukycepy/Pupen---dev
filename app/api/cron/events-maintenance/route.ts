import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { getModuleVisibility } from '@/lib/site/modules-server';
import { advanceWaitlistForEvent } from '@/lib/rsvp/waitlist';
import { updateEventOrderStatus } from '@/lib/rsvp/orders';
import { expirePendingWaitlistOffers } from '@/lib/rsvp/waitlistOffers';
import { buildTicketPdfUrl } from '@/lib/tickets/pdf';
import { eventWhen, normalizeTicketing, sendSimpleEmail, simpleEmailHtml, TICKETING_COLUMNS } from '@/lib/events/ticketing';
import { waitlistConfigForEvent } from '@/lib/events/manage-registration';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type EventRow = Record<string, unknown> & { id: string; title: string; title_en: string | null; date: string | null; location: string | null; end_date: string | null };

/**
 * GET /api/cron/events-maintenance (CRON_SECRET) – údržba akcí s pokročilým ticketingem:
 *  1) auto-storno nezaplacených rezervací po `payment_due_days`,
 *  2) expirace waitlist pozvánek a posun na dalšího v pořadí (limit `waitlist_offer_hours`),
 *  3) připomínky 24 h / 2 h před akcí (deduplikace atomickým „claim“ sloupce *_sent_at),
 *  4) stav akce: `open`/`sold_out` → `ended` po skončení.
 * Běží jen se zapnutým modulem `ticketing_pro` a jen pro akce, které danou volbu mají zapnutou.
 */
export async function GET(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if ((await getModuleVisibility('ticketing_pro')) === 'hidden') return NextResponse.json({ ok: true, disabled: true });

  const supabase = getServerSupabase();
  const now = new Date();
  const since = new Date(now.getTime() - 2 * 86_400_000).toISOString();
  const evRes = await supabase
    .from('events')
    .select(`id, title, title_en, date, end_date, location, ${TICKETING_COLUMNS}`)
    .is('deleted_at', null)
    .gte('date', since)
    .order('date', { ascending: true })
    .limit(300);
  if (evRes.error) return NextResponse.json({ error: evRes.error.message }, { status: 500 });

  const stats = { autoCancelled: 0, offersExpired: 0, promoted: 0, reminders24h: 0, reminders2h: 0, ended: 0 };
  const events = (evRes.data || []) as unknown as EventRow[];
  const byId = new Map(events.map((e) => [e.id, e]));
  const touched = new Set<string>();

  // 1) Auto-storno nezaplacených
  for (const ev of events) {
    const s = normalizeTicketing(ev);
    if (!s.payment_due_days) continue;
    const cutoff = new Date(now.getTime() - s.payment_due_days * 86_400_000).toISOString();
    const res = await supabase
      .from('rsvp')
      .update({ status: 'cancelled', cancelled_at: now.toISOString() })
      .eq('event_id', ev.id)
      .eq('status', 'reserved')
      .is('paid_at', null)
      .lte('created_at', cutoff)
      .select('id, email, event_order_id');
    for (const r of res.data || []) {
      stats.autoCancelled += 1;
      touched.add(ev.id);
      if (r.event_order_id) await updateEventOrderStatus(supabase, String(r.event_order_id), { status: 'cancelled', cancelledAt: now.toISOString(), reservationExpiresAt: null }).catch(() => {});
      await supabase.from('admin_logs').insert([{ admin_email: 'system', admin_name: 'EventsMaintenance', action: 'RSVP_AUTO_CANCEL_UNPAID', target_id: ev.id, details: { rsvpId: r.id, email: r.email, dueDays: s.payment_due_days } }]);
      try {
        const en = false;
        await sendSimpleEmail({
          supabase,
          to: String(r.email || ''),
          subject: `Rezervace zrušena – ${ev.title}`,
          html: simpleEmailHtml({
            title: en ? 'Reservation cancelled' : 'Rezervace byla zrušena',
            paragraphs: [`Rezervace na akci ${ev.title} (${eventWhen(ev.date, 'cs')}) nebyla zaplacena do ${s.payment_due_days} dnů, a proto byla automaticky zrušena.`],
          }),
          meta: { kind: 'rsvp_auto_cancel', rsvpId: r.id, eventId: ev.id },
        });
      } catch {}
    }
  }

  // 2) Waitlist: expirované pozvánky → další v pořadí (jen akce s automatickým waitlistem)
  const expired = await expirePendingWaitlistOffers(supabase, now, 300).catch(() => []);
  for (const o of expired) {
    const id = String(o.event_id || '');
    if (!id) continue;
    stats.offersExpired += 1;
    touched.add(id);
  }
  for (const id of touched) {
    const ev = byId.get(id);
    if (!ev) continue;
    const s = normalizeTicketing(ev);
    if (!s.waitlist_auto_enabled) continue;
    try {
      const config = await waitlistConfigForEvent(supabase, s);
      const r = (await advanceWaitlistForEvent({ supabase, eventId: id, reason: 'reservation_expiry', config, actor: { email: 'system', name: 'EventsMaintenance' }, now, lang: 'cs' })) as { promoted?: number };
      stats.promoted += Number(r?.promoted || 0);
    } catch {}
  }

  // 3) Připomínky 24 h / 2 h
  for (const ev of events) {
    const s = normalizeTicketing(ev);
    if (!s.reminders_enabled || !ev.date) continue;
    const startMs = new Date(ev.date).getTime();
    const diffH = (startMs - now.getTime()) / 3_600_000;
    if (diffH <= 0 || diffH > 24.5) continue;
    const stage: '24h' | '2h' = diffH <= 2.5 ? '2h' : '24h';
    if (stage === '24h' && diffH < 3) continue;
    const col = stage === '24h' ? 'reminder_24h_sent_at' : 'reminder_2h_sent_at';
    // Atomický claim: řádek si „zabere“ jen jeden běh cronu → žádné dvojí odeslání.
    const claim = await supabase
      .from('rsvp')
      .update({ [col]: now.toISOString() })
      .eq('event_id', ev.id)
      .in('status', ['confirmed', 'paid'])
      .is(col, null)
      .select('id, email, name, qr_token, qr_code')
      .limit(500);
    for (const r of claim.data || []) {
      if (!r.email) continue;
      const pdf = buildTicketPdfUrl(String(r.qr_code || r.qr_token || ''), 'cs');
      try {
        await sendSimpleEmail({
          supabase,
          to: String(r.email),
          subject: stage === '24h' ? `Zítra: ${ev.title}` : `Za chvíli začíná: ${ev.title}`,
          html: simpleEmailHtml({
            title: stage === '24h' ? 'Připomínka akce – zítra' : 'Připomínka akce – za 2 hodiny',
            paragraphs: [
              `Ahoj${r.name ? ` ${r.name}` : ''}, akce ${ev.title} začíná ${eventWhen(ev.date, 'cs')}${ev.location ? ` (${ev.location})` : ''}.`,
              'U vstupu ukaž QR kód vstupenky.',
            ],
            cta: pdf ? { label: 'Otevřít vstupenku', url: pdf } : null,
          }),
          meta: { kind: `event_reminder_${stage}`, rsvpId: r.id, eventId: ev.id },
        });
        if (stage === '24h') stats.reminders24h += 1;
        else stats.reminders2h += 1;
      } catch {}
    }
  }

  // 4) Stav akce po skončení
  for (const ev of events) {
    const s = normalizeTicketing(ev);
    if (s.lifecycle_status !== 'open' && s.lifecycle_status !== 'sold_out') continue;
    const endMs = new Date(String(ev.end_date || ev.date || '')).getTime() + (ev.end_date ? 0 : 12 * 3_600_000);
    if (Number.isFinite(endMs) && endMs < now.getTime()) {
      const up = await supabase.from('events').update({ lifecycle_status: 'ended' }).eq('id', ev.id).in('lifecycle_status', ['open', 'sold_out']).select('id');
      stats.ended += (up.data || []).length;
    }
  }

  return NextResponse.json({ ok: true, ...stats, at: now.toISOString() });
}
