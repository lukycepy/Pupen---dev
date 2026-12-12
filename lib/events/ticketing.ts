import crypto from 'node:crypto';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getMailerWithSettingsOrQueueTransporter, getSenderFromSettings } from '@/lib/email/mailer';
import { sendMailWithQueueFallback } from '@/lib/email/queue';
import { stripHtmlToText } from '@/lib/richtext-shared';
import { formatDateTimePrague } from '@/lib/time/prague';

/**
 * Pokročilý ticketing: stavový automat akce, oddělená kapacita/cena pro členy a veřejnost,
 * přednostní registrace členů, týmové přihlášky, +1 doprovod a management token
 * (samoobslužné storno / předání vstupenky). Všechny volby jsou ve výchozím stavu vypnuté.
 */

import { EVENT_LIFECYCLE, type EventLifecycle, type EventTicketingSettings } from './ticketing-types';

export { EVENT_LIFECYCLE, LIFECYCLE_TRANSITIONS } from './ticketing-types';
export type { EventLifecycle, EventTicketingSettings } from './ticketing-types';

export const TICKETING_COLUMNS =
  'lifecycle_status, member_capacity, public_capacity, member_price_czk, public_price_czk, early_access_until, team_registration_enabled, team_min_size, team_max_size, plus_one_enabled, self_cancel_enabled, cancel_deadline_hours, self_transfer_enabled, payment_due_days, waitlist_auto_enabled, waitlist_offer_hours, reminders_enabled';

export const DEFAULT_TICKETING: EventTicketingSettings = {
  lifecycle_status: null,
  member_capacity: null,
  public_capacity: null,
  member_price_czk: null,
  public_price_czk: null,
  early_access_until: null,
  team_registration_enabled: false,
  team_min_size: null,
  team_max_size: null,
  plus_one_enabled: false,
  self_cancel_enabled: false,
  cancel_deadline_hours: 24,
  self_transfer_enabled: false,
  payment_due_days: null,
  waitlist_auto_enabled: false,
  waitlist_offer_hours: 12,
  reminders_enabled: false,
};

type SupabaseLike = { from: (table: string) => any };

const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function normalizeTicketing(row: Record<string, unknown> | null | undefined): EventTicketingSettings {
  const r = row || {};
  const life = String(r.lifecycle_status || '');
  return {
    lifecycle_status: (EVENT_LIFECYCLE as readonly string[]).includes(life) ? (life as EventLifecycle) : null,
    member_capacity: numOrNull(r.member_capacity),
    public_capacity: numOrNull(r.public_capacity),
    member_price_czk: numOrNull(r.member_price_czk),
    public_price_czk: numOrNull(r.public_price_czk),
    early_access_until: r.early_access_until ? String(r.early_access_until) : null,
    team_registration_enabled: r.team_registration_enabled === true,
    team_min_size: numOrNull(r.team_min_size),
    team_max_size: numOrNull(r.team_max_size),
    plus_one_enabled: r.plus_one_enabled === true,
    self_cancel_enabled: r.self_cancel_enabled === true,
    cancel_deadline_hours: numOrNull(r.cancel_deadline_hours) ?? 24,
    self_transfer_enabled: r.self_transfer_enabled === true,
    payment_due_days: numOrNull(r.payment_due_days),
    waitlist_auto_enabled: r.waitlist_auto_enabled === true,
    waitlist_offer_hours: numOrNull(r.waitlist_offer_hours) ?? 12,
    reminders_enabled: r.reminders_enabled === true,
  };
}

/** Načte nastavení ticketingu akce; na DB bez migrace vrátí výchozí (vše vypnuto). */
export async function loadEventTicketing(supabase: SupabaseLike, eventId: string): Promise<EventTicketingSettings> {
  try {
    const res = await supabase.from('events').select(TICKETING_COLUMNS).eq('id', eventId).maybeSingle();
    if (res.error) return { ...DEFAULT_TICKETING };
    return normalizeTicketing(res.data);
  } catch {
    return { ...DEFAULT_TICKETING };
  }
}

/** Validace a normalizace vstupu z admin formuláře akce. */
export function parseTicketingInput(body: Record<string, unknown>): { ok: true; row: Partial<EventTicketingSettings> } | { ok: false; error: string } {
  const out: Partial<EventTicketingSettings> = {};
  const int = (v: unknown, min: number, max: number) => {
    const n = numOrNull(v);
    return n === null ? null : Math.min(max, Math.max(min, Math.round(n)));
  };
  const money = (v: unknown) => {
    const n = numOrNull(v);
    return n === null ? null : Math.max(0, Math.round(n * 100) / 100);
  };
  if ('lifecycle_status' in body) {
    const v = String(body.lifecycle_status || '');
    if (v && !(EVENT_LIFECYCLE as readonly string[]).includes(v)) return { ok: false, error: 'LIFECYCLE_INVALID' };
    out.lifecycle_status = (v || null) as EventLifecycle | null;
  }
  if ('member_capacity' in body) out.member_capacity = int(body.member_capacity, 0, 100000);
  if ('public_capacity' in body) out.public_capacity = int(body.public_capacity, 0, 100000);
  if ('member_price_czk' in body) out.member_price_czk = money(body.member_price_czk);
  if ('public_price_czk' in body) out.public_price_czk = money(body.public_price_czk);
  if ('early_access_until' in body) {
    const d = body.early_access_until ? new Date(String(body.early_access_until)) : null;
    if (d && !Number.isFinite(d.getTime())) return { ok: false, error: 'EARLY_ACCESS_INVALID' };
    out.early_access_until = d ? d.toISOString() : null;
  }
  for (const k of ['team_registration_enabled', 'plus_one_enabled', 'self_cancel_enabled', 'self_transfer_enabled', 'waitlist_auto_enabled', 'reminders_enabled'] as const) {
    if (k in body) out[k] = body[k] === true;
  }
  if ('team_min_size' in body) out.team_min_size = int(body.team_min_size, 1, 50);
  if ('team_max_size' in body) out.team_max_size = int(body.team_max_size, 1, 50);
  if (out.team_min_size && out.team_max_size && out.team_min_size > out.team_max_size) return { ok: false, error: 'TEAM_SIZE_INVALID' };
  if ('cancel_deadline_hours' in body) out.cancel_deadline_hours = int(body.cancel_deadline_hours, 0, 8760) ?? 24;
  if ('payment_due_days' in body) out.payment_due_days = int(body.payment_due_days, 1, 90);
  if ('waitlist_offer_hours' in body) out.waitlist_offer_hours = int(body.waitlist_offer_hours, 1, 168) ?? 12;
  return { ok: true, row: out };
}

/** Uzavřená registrace podle stavového automatu (NULL = původní chování). */
export function lifecycleBlocksRegistration(status: EventLifecycle | null): string | null {
  if (!status) return null;
  if (status === 'draft' || status === 'planned') return 'RSVP_NOT_OPEN';
  if (status === 'ended') return 'RSVP_CLOSED';
  if (status === 'cancelled') return 'RSVP_EVENT_CANCELLED';
  return null;
}

export function isEarlyAccessActive(s: EventTicketingSettings, now = new Date()) {
  return !!s.early_access_until && new Date(s.early_access_until).getTime() > now.getTime();
}

export type TeamMember = { name: string; email: string | null };

export function normalizeTeamMembers(input: unknown, max = 50): TeamMember[] {
  if (!Array.isArray(input)) return [];
  const out: TeamMember[] = [];
  for (const raw of input.slice(0, max)) {
    const r = (raw || {}) as Record<string, unknown>;
    const name = String(r.name || '').trim().slice(0, 120);
    if (!name) continue;
    const email = String(r.email || '').trim().toLowerCase().slice(0, 150);
    out.push({ name, email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Management token (samoobslužné storno / předání)
// ---------------------------------------------------------------------------

export function generateManageToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function hashManageToken(token: string) {
  return crypto.createHash('sha256').update(`pupen-rsvp-manage:v1:${token}`).digest('hex');
}

export function cleanManageToken(raw: unknown) {
  return String(raw || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

export function buildManageUrl(token: string, lang: 'cs' | 'en' = 'cs') {
  return `${getPublicBaseUrl()}/${lang}/vstupenka/sprava?t=${encodeURIComponent(token)}`;
}

/** Vytvoří nový management token pro registraci (starý odkaz tím přestane platit). */
export async function rotateManageToken(supabase: SupabaseLike, rsvpId: string) {
  const token = generateManageToken();
  const res = await supabase.from('rsvp').update({ manage_token_hash: hashManageToken(token) }).eq('id', rsvpId);
  if (res.error) throw res.error;
  return token;
}

export function cancelDeadline(eventDate: string | null, s: EventTicketingSettings) {
  if (!eventDate) return null;
  const d = new Date(eventDate);
  if (!Number.isFinite(d.getTime())) return null;
  return new Date(d.getTime() - s.cancel_deadline_hours * 3600_000);
}

export function generateQrToken() {
  return crypto.randomBytes(16).toString('hex').toUpperCase();
}

// ---------------------------------------------------------------------------
// Jednoduché systémové e-maily (předání, připomínky)
// ---------------------------------------------------------------------------

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export function simpleEmailHtml(opts: { title: string; paragraphs: string[]; cta?: { label: string; url: string } | null }) {
  const p = opts.paragraphs.map((x) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#1c1917;">${escapeHtml(x)}</p>`).join('');
  const cta = opts.cta
    ? `<p style="margin:18px 0;"><a href="${escapeHtml(opts.cta.url)}" style="display:inline-block;padding:12px 18px;border-radius:12px;background:#15803d;color:#ffffff;font-weight:800;text-decoration:none;">${escapeHtml(opts.cta.label)}</a></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#fafaf9;font-family:Arial,sans-serif;"><div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:18px;padding:24px;"><h1 style="margin:0 0 16px;font-size:20px;color:#14532d;">${escapeHtml(opts.title)}</h1>${p}${cta}<p style="margin:18px 0 0;font-size:12px;color:#78716c;">Studentský spolek Pupen, z.s. · pupen.org</p></div></body></html>`;
}

export async function sendSimpleEmail(opts: {
  supabase: any;
  to: string;
  subject: string;
  html: string;
  meta: Record<string, unknown>;
}) {
  const transporter = await getMailerWithSettingsOrQueueTransporter();
  const from = await getSenderFromSettings('events');
  await sendMailWithQueueFallback({
    transporter,
    supabase: opts.supabase,
    meta: opts.meta as never,
    message: { from, to: opts.to, subject: opts.subject, html: opts.html, text: stripHtmlToText(opts.html) },
  });
}

export function eventWhen(date: string | null | undefined, lang: 'cs' | 'en') {
  return date ? formatDateTimePrague(date, lang) : '—';
}
