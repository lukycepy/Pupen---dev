import { normalizeTicketToken } from './token';

type SupabaseLike = { from: (table: string) => any };

export type TicketBundle = {
  token: string;
  rsvp: {
    id: string;
    eventId: string;
    name: string;
    email: string;
    status: string;
    attendees: string[];
    pricingLabel: string | null;
    pricingLabelEn: string | null;
    ticketType: string | null;
    priceTotal: number | null;
    checkedIn: boolean;
  };
  event: {
    id: string;
    title: string;
    titleEn: string | null;
    date: string | null;
    endDate: string | null;
    location: string | null;
    locationEn: string | null;
  };
};

const RSVP_FULL =
  'id, event_id, name, email, status, attendees, pricing_label, pricing_label_en, ticket_type, price_total, checked_in, qr_token, qr_code';
const RSVP_BASIC = 'id, event_id, name, email, status, attendees, checked_in, qr_token, qr_code';

function isMissingColumn(message: string) {
  return /(schema cache|does not exist|column)/i.test(message);
}

/** Načte vstupenku + akci podle tokenu (token se nejdřív bezpečně normalizuje). */
export async function loadTicketBundle(supabase: SupabaseLike, rawToken: unknown): Promise<TicketBundle | null> {
  const token = normalizeTicketToken(rawToken);
  if (!token) return null;

  const run = (select: string) => supabase.from('rsvp').select(select).or(`qr_token.eq.${token},qr_code.eq.${token}`).limit(1).maybeSingle();
  let res = await run(RSVP_FULL);
  if (res.error && isMissingColumn(String(res.error.message || ''))) res = await run(RSVP_BASIC);
  if (res.error) throw res.error;
  const r = res.data as Record<string, any> | null;
  if (!r?.id || !r.event_id) return null;

  let ev = await supabase.from('events').select('id, title, title_en, date, end_date, location, location_en').eq('id', r.event_id).maybeSingle();
  if (ev.error && isMissingColumn(String(ev.error.message || ''))) {
    ev = await supabase.from('events').select('id, title, title_en, date, location').eq('id', r.event_id).maybeSingle();
  }
  if (ev.error) throw ev.error;
  const e = (ev.data || {}) as Record<string, any>;

  const attendees = Array.isArray(r.attendees)
    ? r.attendees.map((a: any) => String(a?.name || '').trim()).filter(Boolean)
    : [];

  return {
    token,
    rsvp: {
      id: String(r.id),
      eventId: String(r.event_id),
      name: String(r.name || ''),
      email: String(r.email || ''),
      status: String(r.status || ''),
      attendees,
      pricingLabel: r.pricing_label ? String(r.pricing_label) : null,
      pricingLabelEn: r.pricing_label_en ? String(r.pricing_label_en) : null,
      ticketType: r.ticket_type ? String(r.ticket_type) : null,
      priceTotal: typeof r.price_total === 'number' ? r.price_total : r.price_total != null ? Number(r.price_total) : null,
      checkedIn: r.checked_in === true,
    },
    event: {
      id: String(e.id || r.event_id),
      title: String(e.title || ''),
      titleEn: e.title_en ? String(e.title_en) : null,
      date: e.date ? String(e.date) : null,
      endDate: e.end_date ? String(e.end_date) : null,
      location: e.location ? String(e.location) : null,
      locationEn: e.location_en ? String(e.location_en) : null,
    },
  };
}

/** Do Walletu jen aktivní (potvrzené) vstupenky – ne rezervace čekající na platbu, waitlist ani zrušené. */
export function isTicketWalletEligible(status: string) {
  return status === 'confirmed' || status === 'paid';
}

export const TICKET_TYPE_LABELS: Record<string, { cs: string; en: string }> = {
  free: { cs: 'Zdarma', en: 'Free' },
  member: { cs: 'Členská', en: 'Member' },
  standard: { cs: 'Standard', en: 'Standard' },
  vip: { cs: 'VIP', en: 'VIP' },
};

export function ticketTypeLabel(bundle: TicketBundle, lang: 'cs' | 'en') {
  const label = lang === 'en' ? bundle.rsvp.pricingLabelEn || bundle.rsvp.pricingLabel : bundle.rsvp.pricingLabel;
  if (label) return label;
  const t = bundle.rsvp.ticketType ? TICKET_TYPE_LABELS[bundle.rsvp.ticketType] : null;
  return t ? t[lang] : lang === 'en' ? 'Admission' : 'Vstupné';
}
