/**
 * Modul 3: sdílené konstanty, typy a čisté funkce pro registrace na akce, vstupenky a check-in.
 * Bez přístupu k DB, používá je server (API, stránky) i klient (formulář, admin, čtečka).
 */
import type { Lang, PublicEvent } from '@/lib/content';

export const REGISTRATION_STATUSES = ['confirmed', 'pending_payment', 'waitlist', 'cancelled'] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];
export const PAYMENT_STATUSES = ['not_required', 'unpaid', 'paid', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CUSTOM_FIELD_TYPES = ['text', 'select', 'checkbox'] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];
export type CustomField = {
  id: string;
  label_cs: string;
  label_en: string;
  type: CustomFieldType;
  required: boolean;
  options: string[];
};
export type CustomAnswers = Record<string, string | boolean>;

export const REGISTRATION_LIMITS = {
  nameMin: 2,
  name: 120,
  email: 254,
  phone: 30,
  answer: 500,
  fields: 20,
  options: 20,
  option: 80,
  label: 200,
  price: 100000,
  retentionMin: 1,
  retentionMax: 3650,
} as const;
export const DEFAULT_RETENTION_DAYS = 90;
export const REGISTRATION_HONEYPOT = 'website';

export const TICKET_TOKEN_RE = /^[A-Za-z0-9_-]{32,80}$/;
export const VS_PREFIX_RE = /^[1-9][0-9]{0,3}$/;
export const PHONE_RE = /^\+?[0-9 ()-]{6,30}$/;

/** Registrace pro admin seznam a check-in. */
export type AdminRegistration = {
  id: string;
  event_id: string;
  user_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  custom_answers: CustomAnswers;
  status: RegistrationStatus;
  payment_status: PaymentStatus;
  amount_czk: number;
  variable_symbol: string | null;
  lang: Lang;
  promoted_at: string | null;
  paid_at: string | null;
  cancelled_at: string | null;
  checked_in_at: string | null;
  gdpr_consent_at: string;
  anonymized_at: string | null;
  created_at: string;
  seats: number;
  guest_names: string | null;
  team_name?: string | null;
  photo_consent: boolean | null;
  discount_czk: number;
  confirm_by: string | null;
  confirmed_at: string | null;
  refund_due_czk: number | null;
};

export const ADMIN_REGISTRATION_COLUMNS =
  'id, event_id, user_id, team_name, full_name, email, phone, custom_answers, status, payment_status, amount_czk, variable_symbol, lang, promoted_at, paid_at, cancelled_at, checked_in_at, gdpr_consent_at, anonymized_at, created_at, seats, guest_names, photo_consent, discount_czk, confirm_by, confirmed_at, refund_due_czk';

export type RegistrationCounts = { confirmed: number; pending_payment: number; waitlist: number; cancelled: number; checked_in: number; total: number; seats: number };

export function countRegistrations(rows: (Pick<AdminRegistration, 'status' | 'checked_in_at'> & { seats?: number })[]): RegistrationCounts {
  const counts: RegistrationCounts = { confirmed: 0, pending_payment: 0, waitlist: 0, cancelled: 0, checked_in: 0, total: 0, seats: 0 };
  for (const r of rows) {
    counts[r.status] += 1;
    if (r.status !== 'cancelled') counts.total += 1;
    if (r.status === 'confirmed' || r.status === 'pending_payment') counts.seats += r.seats ?? 1;
    if (r.checked_in_at) counts.checked_in += 1;
  }
  return counts;
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Definice vlastních polí z DB (EVT-008), neplatné položky se zahodí. */
export function normalizeCustomFields(raw: unknown): CustomField[] {
  const L = REGISTRATION_LIMITS;
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .slice(0, L.fields)
    .map(obj)
    .map((f) => ({
      id: typeof f.id === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(f.id) ? f.id : '',
      label_cs: typeof f.label_cs === 'string' ? f.label_cs.slice(0, L.label) : '',
      label_en: typeof f.label_en === 'string' ? f.label_en.slice(0, L.label) : '',
      type: (CUSTOM_FIELD_TYPES as readonly string[]).includes(f.type as string) ? (f.type as CustomFieldType) : 'text',
      required: f.required === true,
      options: Array.isArray(f.options)
        ? f.options.filter((o): o is string => typeof o === 'string' && !!o.trim()).map((o) => o.slice(0, L.option)).slice(0, L.options)
        : [],
    }))
    .filter((f) => {
      if (!f.id || !f.label_cs.trim() || seen.has(f.id)) return false;
      if (f.type === 'select' && !f.options.length) return false;
      seen.add(f.id);
      return true;
    });
}

export function customFieldLabel(field: CustomField, lang: Lang): string {
  return lang === 'en' && field.label_en.trim() ? field.label_en : field.label_cs;
}

/**
 * Ověří odpovědi na vlastní pole: neznámé klíče zahodí, povinná pole vyžaduje, výběr musí být z možností.
 * Vrací null při neplatném vstupu.
 */
export function validateCustomAnswers(fields: CustomField[], raw: unknown): CustomAnswers | null {
  const input = obj(raw);
  const out: CustomAnswers = {};
  for (const f of fields) {
    const value = input[f.id];
    if (f.type === 'checkbox') {
      const checked = value === true;
      if (f.required && !checked) return null;
      out[f.id] = checked;
      continue;
    }
    const text = typeof value === 'string' ? value.trim() : '';
    if (text.length > REGISTRATION_LIMITS.answer) return null;
    if (f.required && !text) return null;
    if (f.type === 'select' && text && !f.options.includes(text)) return null;
    if (text) out[f.id] = text;
  }
  return out;
}

/** Čitelná podoba odpovědí (admin, e-mail, check-in, CSV). */
export function describeAnswers(fields: CustomField[], answers: CustomAnswers, lang: Lang, yes: string, no: string): { label: string; value: string }[] {
  return fields
    .filter((f) => answers[f.id] !== undefined && answers[f.id] !== '')
    .map((f) => ({ label: customFieldLabel(f, lang), value: typeof answers[f.id] === 'boolean' ? (answers[f.id] ? yes : no) : String(answers[f.id]) }));
}

export type RegistrationWindow = 'disabled' | 'not_yet' | 'open' | 'closed';

/** Stav registrace podle přepínače, stavu akce a termínů (výchozí uzávěrka = konec, jinak začátek akce). */
export function registrationWindow(
  event: Pick<PublicEvent, 'registration_enabled' | 'registration_opens_at' | 'registration_closes_at' | 'status' | 'starts_at' | 'ends_at'>,
  now = Date.now(),
  earlyMember = false,
): RegistrationWindow {
  if (!event.registration_enabled) return 'disabled';
  if (event.status === 'cancelled' || event.status === 'finished' || event.status === 'draft') return 'closed';
  if (event.registration_opens_at && Date.parse(event.registration_opens_at) > now && !earlyMember) return 'not_yet';
  const closes = Date.parse(event.registration_closes_at || event.ends_at || event.starts_at);
  if (Number.isFinite(closes) && closes <= now) return 'closed';
  return 'open';
}

/** Cena v Kč: 0 → zdarma, celé koruny bez desetin. */
export function formatCzk(amount: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', {
    style: 'currency',
    currency: 'CZK',
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** Token z naskenovaného QR: buď celá adresa vstupenky (…/vstupenka/<token>), nebo samotný token. */
export function extractTicketToken(text: string): string | null {
  const value = text.trim();
  const fromUrl = value.match(/\/vstupenka\/([A-Za-z0-9_-]{32,80})(?:[/?#]|$)/);
  if (fromUrl) return fromUrl[1];
  return TICKET_TOKEN_RE.test(value) ? value : null;
}

/** Token členské karty z QR (`…/clen/overeni/<token>`): jedním skenem se odbaví všechny vstupenky člena na akci. */
export function extractMemberCardToken(text: string): string | null {
  return text.trim().match(/\/clen\/overeni\/([A-Za-z0-9_-]{32,80})(?:[/?#]|$)/)?.[1] ?? null;
}

export function ticketPath(lang: Lang, token: string): string {
  return `/${lang}/vstupenka/${token}`;
}

/** Je registrace platná pro vstup? Jen potvrzená (zdarma nebo zaplacená). */
export function isValidForEntry(r: Pick<AdminRegistration, 'status' | 'anonymized_at'>): boolean {
  return r.status === 'confirmed' && !r.anonymized_at;
}

export const CHECK_IN_RESULTS = ['ok', 'already', 'unpaid', 'waitlist', 'cancelled', 'invalid'] as const;
export type CheckInResult = (typeof CHECK_IN_RESULTS)[number];

/** Hromadná zpráva účastníkům (EVT-029 / EVT-049): komu a jak dlouhý text. */
export const EVENT_NOTICE_AUDIENCES = ['all', 'confirmed', 'waitlist'] as const;
export type EventNoticeAudience = (typeof EVENT_NOTICE_AUDIENCES)[number];
export const EVENT_NOTICE_LIMITS = { subject: 200, body: 5000 } as const;
/** EVT-017: splatnost nezaplacené registrace ve dnech (null = bez automatického storna). */
export const PAYMENT_DUE_DAYS_MAX = 60;

// ---------------------------------------------------------------------------
// Pravidla registrace (migrace 019): EVT-004, 006, 018, 040, 041, 055, 060. Vše výchozí vypnuto ('{}').
// ---------------------------------------------------------------------------
export const GUESTS_MAX = 5;
export const CODE_RE = /^[A-Z0-9-]{3,32}$/;
export const DOMAIN_RE = /^(?=.{3,100}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export type RegistrationRules = {
  /** EVT-004: členové se mohou registrovat X hodin před veřejným otevřením. */
  early_access_hours?: number;
  /** EVT-055: jen e-maily z těchto domén (včetně poddomén). */
  email_domains?: string[];
  /** EVT-040: nejvýš tolik doprovodných osob (0–5). */
  max_guests?: number;
  /** EVT-009: týmové přihlášky (kapitán + členové). */
  team?: { min: number; max: number };
  /** EVT-041: povinný souhlas s focením a natáčením. */
  require_photo_consent?: boolean;
  /** EVT-019: registrace jen s platným kódem. */
  require_code?: boolean;
  /** EVT-006: náhradník musí potvrdit uvolněné místo do X hodin, jinak propadne. */
  confirm_hours?: number;
  /** EVT-018: vratka při storno podle času do začátku akce. */
  refund?: { full_hours?: number; partial_hours?: number; partial_percent?: number };
  /** EVT-060: online akce (odkaz je v events.online_url, vidí ho jen potvrzený účastník). */
  online?: boolean;
};

function int(v: unknown, min: number, max: number): number | undefined {
  const n = typeof v === 'number' ? v : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}

/** Normalizace pravidel z DB: neplatné položky se zahodí. */
export function normalizeRules(raw: unknown): RegistrationRules {
  const r = obj(raw);
  const out: RegistrationRules = {};
  const early = int(r.early_access_hours, 1, 720);
  if (early) out.early_access_hours = early;
  if (Array.isArray(r.email_domains)) {
    const list = r.email_domains.filter((d): d is string => typeof d === 'string').map((d) => d.trim().toLowerCase()).filter((d) => DOMAIN_RE.test(d)).slice(0, 20);
    if (list.length) out.email_domains = Array.from(new Set(list));
  }
  const guests = int(r.max_guests, 1, GUESTS_MAX);
  if (guests) out.max_guests = guests;
  const team = obj(r.team);
  const teamMax = int(team.max, 2, GUESTS_MAX + 1);
  if (teamMax) {
    out.team = { min: int(team.min, 2, teamMax) ?? 2, max: teamMax };
    out.max_guests = teamMax - 1;
  }
  if (r.require_photo_consent === true) out.require_photo_consent = true;
  if (r.require_code === true) out.require_code = true;
  const confirm = int(r.confirm_hours, 1, 720);
  if (confirm) out.confirm_hours = confirm;
  const refund = obj(r.refund);
  const full = int(refund.full_hours, 0, 8760);
  const partial = int(refund.partial_hours, 0, 8760);
  const percent = int(refund.partial_percent, 1, 99);
  if (full !== undefined || (partial !== undefined && percent)) {
    out.refund = { ...(full !== undefined ? { full_hours: full } : {}), ...(partial !== undefined && percent ? { partial_hours: partial, partial_percent: percent } : {}) };
  }
  if (r.online === true) out.online = true;
  return out;
}

/** Splňuje e-mail omezení domén (EVT-055)? Bez omezení vždy true. */
export function emailDomainAllowed(email: string, domains: string[] | undefined): boolean {
  if (!domains?.length) return true;
  const domain = email.trim().toLowerCase().split('@')[1] ?? '';
  return domains.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/**
 * Vratná částka při zrušení zaplacené registrace (EVT-018): bez pravidla se vrací vše, s pravidlem
 * podle počtu hodin do začátku (plná → částečná → nic).
 */
export function refundDue(rules: RegistrationRules, amount: number, startsAt: string, now = Date.now()): number {
  if (!(amount > 0)) return 0;
  if (!rules.refund) return amount;
  const hours = (Date.parse(startsAt) - now) / 3_600_000;
  const { full_hours, partial_hours, partial_percent } = rules.refund;
  if (full_hours !== undefined && hours >= full_hours) return amount;
  if (partial_hours !== undefined && partial_percent && hours >= partial_hours) return Math.round(amount * partial_percent) / 100;
  return 0;
}

/** Je před otevřením registrace už otevřeno pro členy (EVT-004)? */
export function memberEarlyAccess(event: Pick<PublicEvent, 'registration_opens_at'> & { registration_rules: RegistrationRules }, isMember: boolean, now = Date.now()): boolean {
  const hours = event.registration_rules.early_access_hours;
  if (!isMember || !hours || !event.registration_opens_at) return false;
  return now >= Date.parse(event.registration_opens_at) - hours * 3_600_000;
}
