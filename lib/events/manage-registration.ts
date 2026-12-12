import { DEFAULT_WAITLIST_CONFIG, getWaitlistConfigFromAdminLogs } from '@/lib/rsvp/waitlistConfig';
import { advanceWaitlistForEvent } from '@/lib/rsvp/waitlist';
import { updateEventOrderStatus } from '@/lib/rsvp/orders';
import { updateWaitlistOfferStatus } from '@/lib/rsvp/waitlistOffers';
import { renderEmailTemplateWithDbOverride } from '@/lib/email/render';
import {
  buildManageUrl,
  cancelDeadline,
  eventWhen,
  generateManageToken,
  generateQrToken,
  hashManageToken,
  loadEventTicketing,
  sendSimpleEmail,
  simpleEmailHtml,
  type EventTicketingSettings,
} from './ticketing';

/**
 * Samoobslužná správa registrace přes management token (odkaz z e-mailu / z /clen):
 * zrušení registrace do storno deadlinu a předání vstupenky jinému účastníkovi
 * (nový QR, starý se zneplatní a čtečka ho odmítne jako „předaná vstupenka“).
 */

type Supa = any;

export type ManagedRegistration = {
  rsvp: {
    id: string;
    event_id: string;
    name: string | null;
    email: string | null;
    status: string;
    attendees: Array<{ name?: string }> | null;
    checked_in: boolean;
    qr_token: string | null;
    qr_code: string | null;
    event_order_id: string | null;
    revoked_qr_tokens: string[] | null;
    transfer_count: number | null;
    team_name: string | null;
    plus_one_name: string | null;
  };
  event: { id: string; title: string; title_en: string | null; date: string | null; location: string | null; is_member_only: boolean };
  ticketing: EventTicketingSettings;
};

export async function loadByManageToken(supabase: Supa, token: string): Promise<ManagedRegistration | null> {
  if (!token || token.length < 20) return null;
  const r = await supabase
    .from('rsvp')
    .select('id, event_id, name, email, status, attendees, checked_in, qr_token, qr_code, event_order_id, revoked_qr_tokens, transfer_count, team_name, plus_one_name')
    .eq('manage_token_hash', hashManageToken(token))
    .maybeSingle();
  if (r.error || !r.data) return null;
  const ev = await supabase.from('events').select('id, title, title_en, date, location, is_member_only').eq('id', r.data.event_id).maybeSingle();
  if (ev.error || !ev.data) return null;
  return { rsvp: r.data, event: ev.data, ticketing: await loadEventTicketing(supabase, r.data.event_id) };
}

export function manageCapabilities(m: ManagedRegistration, now = new Date()) {
  const deadline = cancelDeadline(m.event.date, m.ticketing);
  const active = ['confirmed', 'paid', 'reserved', 'waitlist'].includes(m.rsvp.status);
  const beforeDeadline = !deadline || now < deadline;
  const started = m.event.date ? new Date(m.event.date).getTime() <= now.getTime() : false;
  return {
    deadline: deadline ? deadline.toISOString() : null,
    canCancel: m.ticketing.self_cancel_enabled && active && !m.rsvp.checked_in && beforeDeadline,
    canTransfer: m.ticketing.self_transfer_enabled && ['confirmed', 'paid'].includes(m.rsvp.status) && !m.rsvp.checked_in && !started,
  };
}

/** Konfigurace waitlistu pro akci: s automatickým waitlistem platí limit nabídky z nastavení akce. */
export async function waitlistConfigForEvent(supabase: Supa, ticketing: EventTicketingSettings) {
  const { config } = await getWaitlistConfigFromAdminLogs(supabase).catch(() => ({ config: DEFAULT_WAITLIST_CONFIG, updatedAt: null }));
  return ticketing.waitlist_auto_enabled ? { ...config, enabled: true, reservationExpiresHours: ticketing.waitlist_offer_hours } : config;
}

export async function cancelRegistration(supabase: Supa, m: ManagedRegistration, actor: string) {
  const now = new Date();
  const up = await supabase.from('rsvp').update({ status: 'cancelled', cancelled_at: now.toISOString(), manage_token_hash: null }).eq('id', m.rsvp.id).neq('status', 'cancelled');
  if (up.error) throw up.error;
  if (m.rsvp.event_order_id) {
    await updateEventOrderStatus(supabase, String(m.rsvp.event_order_id), { status: 'cancelled', cancelledAt: now.toISOString(), reservationExpiresAt: null }).catch(() => {});
  }
  try {
    const offers = await supabase.from('waitlist_offers').select('id').eq('rsvp_id', m.rsvp.id).eq('status', 'pending');
    for (const o of offers.data || []) await updateWaitlistOfferStatus(supabase, String(o.id), { status: 'cancelled', cancelledAt: now.toISOString() }).catch(() => {});
  } catch {}
  await supabase.from('admin_logs').insert([
    { admin_email: actor, admin_name: 'SelfService', action: 'RSVP_CANCEL', target_id: m.event.id, details: { rsvpId: m.rsvp.id, via: 'manage_token', at: now.toISOString() } },
  ]);
  try {
    const config = await waitlistConfigForEvent(supabase, m.ticketing);
    if (config.autoAdvanceOnCancel || m.ticketing.waitlist_auto_enabled) {
      await advanceWaitlistForEvent({ supabase, eventId: m.event.id, reason: 'cancel', config, actor: { email: actor, name: 'SelfService' }, now, lang: 'cs' });
    }
  } catch {}
}

export async function transferRegistration(
  supabase: Supa,
  m: ManagedRegistration,
  input: { name: string; email: string; lang: 'cs' | 'en' },
): Promise<{ ok: true; manageToken: string } | { ok: false; error: string }> {
  const name = input.name.trim().slice(0, 120);
  const email = input.email.trim().toLowerCase().slice(0, 150);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'TRANSFER_BAD_INPUT' };
  if (email === String(m.rsvp.email || '').toLowerCase()) return { ok: false, error: 'TRANSFER_SAME_EMAIL' };

  if (m.event.is_member_only) {
    const prof = await supabase.from('profiles').select('is_member').ilike('email', email).maybeSingle();
    if (!prof.data?.is_member) return { ok: false, error: 'TRANSFER_MEMBERS_ONLY' };
  }
  const dup = await supabase.from('rsvp').select('id').eq('event_id', m.event.id).eq('email', email).in('status', ['confirmed', 'paid', 'reserved', 'waitlist']).limit(1);
  if ((dup.data || []).length) return { ok: false, error: 'TRANSFER_ALREADY_REGISTERED' };

  if (!m.rsvp.qr_token) return { ok: false, error: 'TRANSFER_CONFLICT' };
  const now = new Date();
  const qr = generateQrToken();
  const manageToken = generateManageToken();
  const revoked = Array.from(new Set([...(m.rsvp.revoked_qr_tokens || []), m.rsvp.qr_token, m.rsvp.qr_code].filter(Boolean) as string[])).slice(-20);
  const attendees = Array.isArray(m.rsvp.attendees) && m.rsvp.attendees.length ? [{ ...m.rsvp.attendees[0], name }, ...m.rsvp.attendees.slice(1)] : [{ name }];
  const previousEmail = String(m.rsvp.email || '');

  // Optimistický zámek: předání proběhne jen nad stále stejným (nepředaným) QR tokenem.
  const up = await supabase
    .from('rsvp')
    .update({
      name,
      email,
      attendees,
      qr_token: qr,
      qr_code: qr,
      revoked_qr_tokens: revoked,
      transferred_at: now.toISOString(),
      transfer_count: Number(m.rsvp.transfer_count || 0) + 1,
      manage_token_hash: hashManageToken(manageToken),
    })
    .eq('id', m.rsvp.id)
    .eq('qr_token', m.rsvp.qr_token as string)
    .eq('checked_in', false)
    .select('id');
  if (up.error) throw up.error;
  if (!up.data?.length) return { ok: false, error: 'TRANSFER_CONFLICT' };

  await supabase.from('admin_logs').insert([
    { admin_email: previousEmail, admin_name: 'SelfService', action: 'RSVP_TRANSFER', target_id: m.event.id, details: { rsvpId: m.rsvp.id, from: previousEmail, to: email, at: now.toISOString() } },
  ]);

  const title = (input.lang === 'en' && m.event.title_en) || m.event.title;
  try {
    const { subject, html } = await renderEmailTemplateWithDbOverride('ticket', {
      email,
      name,
      eventTitle: m.event.title,
      attendees,
      paymentMethod: 'hotove',
      qrToken: qr,
      status: m.rsvp.status,
      manageUrl: buildManageUrl(manageToken, input.lang),
      lang: input.lang,
    });
    await sendSimpleEmailRaw(supabase, email, subject, html, { kind: 'ticket_transfer', rsvpId: m.rsvp.id });
  } catch {}
  try {
    const en = input.lang === 'en';
    await sendSimpleEmail({
      supabase,
      to: previousEmail,
      subject: en ? `Ticket transferred – ${title}` : `Vstupenka předána – ${title}`,
      html: simpleEmailHtml({
        title: en ? 'Your ticket was transferred' : 'Vaše vstupenka byla předána',
        paragraphs: [
          en ? `Your ticket for ${title} (${eventWhen(m.event.date, 'en')}) now belongs to ${name}.` : `Vaše vstupenka na akci ${title} (${eventWhen(m.event.date, 'cs')}) nyní patří účastníkovi ${name}.`,
          en ? 'The original QR code is no longer valid.' : 'Původní QR kód už není platný.',
        ],
      }),
      meta: { kind: 'ticket_transfer_notice', rsvpId: m.rsvp.id },
    });
  } catch {}
  return { ok: true, manageToken };
}

async function sendSimpleEmailRaw(supabase: Supa, to: string, subject: string, html: string, meta: Record<string, unknown>) {
  await sendSimpleEmail({ supabase, to, subject, html, meta });
}
