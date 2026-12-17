/**
 * Modul 2: sdílené konstanty, typy a čisté funkce pro Aktuality, Akce, Dokumenty, FAQ, kontakt a texty stránek.
 * Bez přístupu k DB, používá je server (API, stránky) i klient (admin editor).
 */

import type { MemberModule } from '@/lib/members';
import { normalizeCustomFields, normalizeRules, type CustomField, type RegistrationRules } from '@/lib/registrations';

export type Lang = 'cs' | 'en';

/** Klíče modulů z migrace 005 (vše výchozí 'hidden'). */
export const CONTENT_MODULES = ['news', 'events', 'documents', 'faq', 'contact', 'clubroom', 'links', 'about'] as const;
export type ContentModule = (typeof CONTENT_MODULES)[number];
/** Moduly s veřejnou stránkou mimo Moduly 2 a 4 (každý má vlastní migraci a řádek v module_settings). */
export const EXTRA_SITE_MODULES = ['calendar', 'trustbox', 'polls', 'partners', 'inventory', 'finance', 'shop', 'office', 'newsletter', 'analytics', 'community', 'integrations', 'admintools', 'showcase', 'board', 'ai', 'chat'] as const;
export type ExtraSiteModule = (typeof EXTRA_SITE_MODULES)[number];
/** Všechny moduly s veřejnou stránkou (Modul 2, Členský portál a Hlasování z Modulu 4, Kalendář, Schránka důvěry). */
export type SiteModule = ContentModule | MemberModule | ExtraSiteModule;

/** Moduly spravované v záložce „Obsah & zprávy“. */
export const CONTENT_TAB_MODULES = ['documents', 'faq', 'links', 'contact', 'about', 'clubroom'] as const;
export type ContentTabModule = (typeof CONTENT_TAB_MODULES)[number];

/** Veřejné cesty modulů (pod /[lang]). */
export const MODULE_PATHS: Record<ContentModule, string> = {
  news: 'aktuality',
  events: 'akce',
  documents: 'dokumenty',
  faq: 'faq',
  contact: 'kontakt',
  clubroom: 'klubovna',
  links: 'links',
  about: 'o-spolku',
};

// ---------------------------------------------------------------------------
// Aktuality
// ---------------------------------------------------------------------------
export const ARTICLE_CATEGORIES = ['news', 'blog', 'report', 'announcement', 'guide'] as const;
export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];
export const ARTICLE_STATUSES = ['draft', 'pending_review', 'published', 'archived'] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

export type Article = {
  id: string;
  slug: string;
  title_cs: string;
  title_en: string;
  excerpt_cs: string;
  excerpt_en: string;
  content_cs: string;
  content_en: string;
  category: ArticleCategory;
  tags: string[];
  cover_image_url: string | null;
  status: ArticleStatus;
  is_featured: boolean;
  published_at: string | null;
  author_id: string | null;
  approved_by: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export const ARTICLE_PUBLIC_COLUMNS =
  'id, slug, title_cs, title_en, excerpt_cs, excerpt_en, content_cs, content_en, category, tags, cover_image_url, status, is_featured, published_at, created_at, updated_at';
export const ARTICLE_LIST_COLUMNS = 'id, slug, title_cs, title_en, excerpt_cs, excerpt_en, category, tags, cover_image_url, is_featured, published_at';

// ---------------------------------------------------------------------------
// Akce
// ---------------------------------------------------------------------------
export const EVENT_TYPES = ['party', 'lecture', 'workshop', 'sport', 'trip', 'meeting', 'culture', 'other'] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export const EVENT_STATUSES = ['draft', 'planned', 'registration_open', 'sold_out', 'finished', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];
export const EVENT_VISIBILITIES = ['public', 'members_only', 'private_link'] as const;
export type EventVisibility = (typeof EVENT_VISIBILITIES)[number];
export const CHECKLIST_PHASES = ['before', 'during', 'after'] as const;
export type ChecklistPhase = (typeof CHECKLIST_PHASES)[number];

export type MapLinks = { lat?: number | null; lng?: number | null; mapy_cz?: string; google_maps?: string; osm?: string };
export type CoOrganizer = { name: string; url: string };

export type PublicEvent = {
  id: string;
  slug: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  event_type: EventType;
  location_name: string;
  location_address: string;
  location_instructions_cs: string;
  location_instructions_en: string;
  map_links: MapLinks;
  starts_at: string;
  ends_at: string | null;
  capacity: number | null;
  cover_image_url: string | null;
  status: EventStatus;
  visibility: EventVisibility;
  is_featured: boolean;
  co_organizers: CoOrganizer[];
  series_id: string | null;
  created_at: string;
  updated_at: string;
  /** Modul 3: registrace (CUST-001: výchozí vypnuto). */
  registration_enabled: boolean;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  price_czk: number;
  price_member_czk: number | null;
  waitlist_enabled: boolean;
  custom_fields: CustomField[];
  registration_retention_days: number;
  registration_rules: RegistrationRules;
  /** EVT-056: venkovní akce, na detailu se ukáže předpověď počasí. */
  outdoor: boolean;
};

export type AdminEvent = PublicEvent & {
  private_token: string | null;
  payment_iban: string | null;
  payment_vs_prefix: string | null;
  online_url: string | null;
  feedback_enabled: boolean;
  lessons_learned: string;
  deleted_at: string | null;
  created_by: string | null;
};

export type ChecklistItem = { id: string; event_id: string; phase: ChecklistPhase; title: string; assignee: string; is_done: boolean; position: number };
export type OrganizerShift = { id: string; event_id: string; role: string; person_name: string; starts_at: string | null; ends_at: string | null; note: string };

/** Sloupce, které smí anon/authenticated číst (práva na sloupce v migraci 005). */
export const EVENT_PUBLIC_COLUMNS =
  'id, slug, title_cs, title_en, description_cs, description_en, event_type, location_name, location_address, location_instructions_cs, location_instructions_en, map_links, starts_at, ends_at, capacity, cover_image_url, status, visibility, is_featured, co_organizers, series_id, created_at, updated_at, registration_enabled, registration_opens_at, registration_closes_at, price_czk, price_member_czk, waitlist_enabled, custom_fields, registration_retention_days, registration_rules, outdoor';

// ---------------------------------------------------------------------------
// Dokumenty, FAQ, kontakt
// ---------------------------------------------------------------------------
export const DOCUMENT_CATEGORIES = ['statutes', 'annual_report', 'ethics', 'minutes', 'other'] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
export type PublicDocument = {
  id: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  category: DocumentCategory;
  file_url: string;
  year: number | null;
  position: number;
  is_published: boolean;
};

export const FAQ_CATEGORIES = ['general', 'membership', 'events', 'study', 'clubroom', 'other'] as const;
export type FaqCategory = (typeof FAQ_CATEGORIES)[number];
export type FaqItem = {
  id: string;
  category: FaqCategory;
  question_cs: string;
  question_en: string;
  answer_cs: string;
  answer_en: string;
  position: number;
  is_published: boolean;
};

export const CONTACT_TOPICS = ['general', 'membership', 'pr', 'it', 'billing'] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];
export const CONTACT_STATUSES = ['new', 'in_progress', 'resolved'] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];
export type ContactMessage = {
  id: string;
  topic: ContactTopic;
  name: string;
  email: string;
  message: string;
  lang: Lang;
  status: ContactStatus;
  created_at: string;
  expires_at: string;
};
export const CONTACT_LIMITS = { nameMin: 2, name: 100, email: 254, messageMin: 10, message: 5000 } as const;
export const CONTACT_HONEYPOT = 'website';

// ---------------------------------------------------------------------------
// Texty stránek (site_settings content.*)
// ---------------------------------------------------------------------------
export const CONTENT_KEYS = {
  about: 'content.about',
  clubroom: 'content.clubroom',
  links: 'content.links',
  contacts: 'content.contacts',
  support: 'content.support',
  routing: 'contact.routing',
} as const;
export type ContentKey = keyof typeof CONTENT_KEYS;

/** Volitelné sociální sítě člena výboru (prázdný řetězec = nevyplněno). */
export type CommitteeSocials = { instagram: string; facebook: string; linkedin: string; web: string };
export const COMMITTEE_SOCIAL_KEYS = ['instagram', 'facebook', 'linkedin', 'web'] as const;
/** Telefon: číslice, mezery, +, závorky, pomlčky (5–30 znaků). */
export const PHONE_RE = /^\+?[0-9 ()\-]{5,30}$/;
export const emptyCommitteeSocials = (): CommitteeSocials => ({ instagram: '', facebook: '', linkedin: '', web: '' });
export type CommitteeMember = { id: string; name: string; role_cs: string; role_en: string; email: string; phone: string; socials: CommitteeSocials; photo_url: string | null };
export type AboutContent = {
  intro_cs: string;
  intro_en: string;
  mission_cs: string;
  mission_en: string;
  history_cs: string;
  history_en: string;
  committee: CommitteeMember[];
};
export type ClubroomRoom = { id: string; code: string; location_cs: string; location_en: string; hours_cs: string; hours_en: string };
export type ClubroomContent = { intro_cs: string; intro_en: string; rules_cs: string; rules_en: string; rooms: ClubroomRoom[] };
export type QuickLink = { id: string; label_cs: string; label_en: string; url: string; highlight: boolean };
export type LinksContent = { intro_cs: string; intro_en: string; items: QuickLink[] };
export type AgendaContact = { id: string; topic_cs: string; topic_en: string; name: string; email: string };
export type ContactsContent = { items: AgendaContact[] };
export type SupportContent = {
  enabled: boolean;
  account_number: string;
  iban: string;
  transparent_url: string;
  note_cs: string;
  note_en: string;
  show_qr: boolean;
};
export type ContactRouting = Record<ContactTopic, string[]>;

export type ContentValues = {
  about: AboutContent;
  clubroom: ClubroomContent;
  links: LinksContent;
  contacts: ContactsContent;
  support: SupportContent;
  routing: ContactRouting;
};

/** Který modul (oprávnění) spravuje který blok textů. Podpora spolku patří k modulu about. */
export const CONTENT_KEY_MODULE: Record<ContentKey, ContentTabModule> = {
  about: 'about',
  clubroom: 'clubroom',
  links: 'links',
  contacts: 'contact',
  support: 'about',
  routing: 'contact',
};

export const CONTENT_LIMITS = { text: 300, longText: 10000, list: 30, url: 500 } as const;

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
function str(value: unknown, max: number = CONTENT_LIMITS.longText): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}
function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.slice(0, CONTENT_LIMITS.list).map(obj) : [];
}
function id(value: unknown, index: number): string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(value) ? value : `item-${index}`;
}

export function parseContent<K extends ContentKey>(key: K, raw: unknown): ContentValues[K] {
  const o = obj(raw);
  switch (key) {
    case 'about':
      return {
        intro_cs: str(o.intro_cs),
        intro_en: str(o.intro_en),
        mission_cs: str(o.mission_cs),
        mission_en: str(o.mission_en),
        history_cs: str(o.history_cs),
        history_en: str(o.history_en),
        committee: list(o.committee).map((m, i) => ({
          id: id(m.id, i),
          name: str(m.name, 120),
          role_cs: str(m.role_cs, 120),
          role_en: str(m.role_en, 120),
          email: str(m.email, 254),
          phone: typeof m.phone === 'string' && PHONE_RE.test(m.phone.trim()) ? m.phone.trim() : '',
          socials: (() => {
            const so = (m.socials && typeof m.socials === 'object' ? m.socials : {}) as Record<string, unknown>;
            const url = (k: string) => (typeof so[k] === 'string' && isHttpsUrl(so[k] as string) ? (so[k] as string) : '');
            return { instagram: url('instagram'), facebook: url('facebook'), linkedin: url('linkedin'), web: url('web') };
          })(),
          photo_url: typeof m.photo_url === 'string' && isHttpsUrl(m.photo_url) ? m.photo_url : null,
        })),
      } as ContentValues[K];
    case 'clubroom':
      return {
        intro_cs: str(o.intro_cs),
        intro_en: str(o.intro_en),
        rules_cs: str(o.rules_cs),
        rules_en: str(o.rules_en),
        rooms: list(o.rooms).map((r, i) => ({
          id: id(r.id, i),
          code: str(r.code, 40),
          location_cs: str(r.location_cs, 300),
          location_en: str(r.location_en, 300),
          hours_cs: str(r.hours_cs, 300),
          hours_en: str(r.hours_en, 300),
        })),
      } as ContentValues[K];
    case 'links':
      return {
        intro_cs: str(o.intro_cs, 300),
        intro_en: str(o.intro_en, 300),
        items: list(o.items)
          .map((l, i) => ({ id: id(l.id, i), label_cs: str(l.label_cs, 80), label_en: str(l.label_en, 80), url: str(l.url, 500), highlight: l.highlight === true }))
          .filter((l) => isSafeLinkUrl(l.url)),
      } as ContentValues[K];
    case 'contacts':
      return {
        items: list(o.items).map((c, i) => ({
          id: id(c.id, i),
          topic_cs: str(c.topic_cs, 200),
          topic_en: str(c.topic_en, 200),
          name: str(c.name, 120),
          email: str(c.email, 254),
        })),
      } as ContentValues[K];
    case 'support':
      return {
        enabled: o.enabled === true,
        account_number: str(o.account_number, 40),
        iban: str(o.iban, 40).replace(/\s+/g, '').toUpperCase(),
        transparent_url: typeof o.transparent_url === 'string' && isHttpsUrl(o.transparent_url) ? o.transparent_url : '',
        note_cs: str(o.note_cs, 1000),
        note_en: str(o.note_en, 1000),
        show_qr: o.show_qr === true,
      } as ContentValues[K];
    case 'routing': {
      const out = {} as ContactRouting;
      for (const topic of CONTACT_TOPICS) {
        const value = o[topic];
        out[topic] = Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && EMAIL_RE.test(v)).slice(0, 5) : [];
      }
      return out as ContentValues[K];
    }
  }
  throw new Error(`Neznámý klíč obsahu: ${String(key)}`);
}

// ---------------------------------------------------------------------------
// Pomocné funkce
// ---------------------------------------------------------------------------
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const TAG_RE = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,29}$/u;

export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !!url.hostname;
  } catch {
    return false;
  }
}

/** Odkaz pro /links a kontakty: https://, mailto:, tel: nebo relativní cesta na tento web. */
export function isSafeLinkUrl(value: string): boolean {
  if (!value || value.length > CONTENT_LIMITS.url) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  if (/^mailto:[^\s]+@[^\s]+$/i.test(value)) return true;
  if (/^tel:\+?[0-9 ()-]{3,20}$/i.test(value)) return true;
  return isHttpsUrl(value);
}

/** Slug z názvu: bez diakritiky, malá písmena, pomlčky. */
export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/g, '');
}

/** Text v daném jazyce, prázdný anglický převezme češtinu. */
export function pick<T extends Record<string, unknown>>(row: T, field: string, lang: Lang): string {
  const en = row[`${field}_en`];
  const cs = row[`${field}_cs`];
  if (lang === 'en' && typeof en === 'string' && en.trim()) return en;
  return typeof cs === 'string' ? cs : '';
}

export function normalizeMapLinks(raw: unknown): MapLinks {
  const o = obj(raw);
  const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
  const url = (v: unknown) => (typeof v === 'string' && isHttpsUrl(v) ? v : '');
  return { lat: num(o.lat, -90, 90), lng: num(o.lng, -180, 180), mapy_cz: url(o.mapy_cz), google_maps: url(o.google_maps), osm: url(o.osm) };
}

export function normalizeCoOrganizers(raw: unknown): CoOrganizer[] {
  return (Array.isArray(raw) ? raw : [])
    .map(obj)
    .map((c) => ({ name: str(c.name, 120), url: typeof c.url === 'string' && isHttpsUrl(c.url) ? c.url : '' }))
    .filter((c) => c.name)
    .slice(0, 10);
}

/**
 * Odkazy na mapy (EVT-042, CUST-002): žádný vložený iframe ani tracking, jen odkazy ven.
 * Vlastní odkaz má přednost, jinak se složí z GPS nebo z adresy.
 */
export function buildMapLinks(event: Pick<PublicEvent, 'map_links' | 'location_name' | 'location_address'>) {
  const links = normalizeMapLinks(event.map_links);
  const hasGps = typeof links.lat === 'number' && typeof links.lng === 'number';
  const query = encodeURIComponent([event.location_name, event.location_address].filter(Boolean).join(', '));
  if (!hasGps && !query && !links.mapy_cz && !links.google_maps && !links.osm) return null;
  const lat = links.lat as number;
  const lng = links.lng as number;
  return {
    hasGps,
    lat: hasGps ? lat : null,
    lng: hasGps ? lng : null,
    mapy_cz: links.mapy_cz || (hasGps ? `https://mapy.cz/zakladni?x=${lng}&y=${lat}&z=17&source=coor&id=${lng}%2C${lat}` : `https://mapy.cz/zakladni?q=${query}`),
    google_maps: links.google_maps || (hasGps ? `https://www.google.com/maps/search/?api=1&query=${lat}%2C${lng}` : `https://www.google.com/maps/search/?api=1&query=${query}`),
    osm: links.osm || (hasGps ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}` : `https://www.openstreetmap.org/search?query=${query}`),
  };
}

export function normalizeEvent<T extends Record<string, unknown>>(row: T): T & PublicEvent {
  return {
    ...row,
    map_links: normalizeMapLinks(row.map_links),
    co_organizers: normalizeCoOrganizers(row.co_organizers),
    registration_enabled: row.registration_enabled === true,
    registration_opens_at: typeof row.registration_opens_at === 'string' ? row.registration_opens_at : null,
    registration_closes_at: typeof row.registration_closes_at === 'string' ? row.registration_closes_at : null,
    price_czk: Number(row.price_czk) || 0,
    price_member_czk: row.price_member_czk === null || row.price_member_czk === undefined ? null : Number(row.price_member_czk),
    waitlist_enabled: row.waitlist_enabled !== false,
    custom_fields: normalizeCustomFields(row.custom_fields),
    registration_retention_days: Number(row.registration_retention_days) || 90,
    registration_rules: normalizeRules(row.registration_rules),
    outdoor: row.outdoor === true,
  } as T & PublicEvent;
}

/** Je akce proběhlá (archiv)? Konec, jinak začátek, je v minulosti, nebo je stav „proběhlo“. */
export function isPastEvent(event: Pick<PublicEvent, 'starts_at' | 'ends_at' | 'status'>, now = Date.now()): boolean {
  if (event.status === 'finished') return true;
  const end = Date.parse(event.ends_at || event.starts_at);
  return Number.isFinite(end) && end < now;
}

/** Akce už začala a ještě neskončila. */
export function isOngoingEvent(event: Pick<PublicEvent, 'starts_at' | 'ends_at' | 'status'>, now = Date.now()): boolean {
  return !isPastEvent(event, now) && Date.parse(event.starts_at) <= now;
}

/** Datum je v budoucnosti (plánovaná publikace, WEB-006). */
export function isFuture(iso: string | null | undefined, now = Date.now()): boolean {
  return !!iso && Date.parse(iso) > now;
}

// ---------------------------------------------------------------------------
// Kontrola kvality před publikací (ADM-051)
// ---------------------------------------------------------------------------
export const QUALITY_ISSUES = ['missing_image', 'short_excerpt', 'short_content', 'missing_en_title', 'missing_en_content', 'missing_location', 'missing_end'] as const;
export type QualityIssue = (typeof QUALITY_ISSUES)[number];

export function articleQuality(a: Pick<Article, 'cover_image_url' | 'excerpt_cs' | 'content_cs' | 'title_en' | 'content_en'>): QualityIssue[] {
  const issues: QualityIssue[] = [];
  if (!a.cover_image_url) issues.push('missing_image');
  if (a.excerpt_cs.trim().length < 40) issues.push('short_excerpt');
  if (a.content_cs.trim().length < 200) issues.push('short_content');
  if (!a.title_en.trim()) issues.push('missing_en_title');
  if (!a.content_en.trim()) issues.push('missing_en_content');
  return issues;
}

export function eventQuality(
  e: Pick<PublicEvent, 'cover_image_url' | 'description_cs' | 'description_en' | 'title_en' | 'location_name' | 'location_address' | 'ends_at'>,
): QualityIssue[] {
  const issues: QualityIssue[] = [];
  if (!e.cover_image_url) issues.push('missing_image');
  if (e.description_cs.trim().length < 80) issues.push('short_content');
  if (!e.title_en.trim()) issues.push('missing_en_title');
  if (!e.description_en.trim()) issues.push('missing_en_content');
  if (!e.location_name.trim() && !e.location_address.trim()) issues.push('missing_location');
  if (!e.ends_at) issues.push('missing_end');
  return issues;
}

export const TRASH_RETENTION_DAYS = 30;

/**
 * Schvalovací workflow (WEB-005): publikovat a schvalovat smí admin a superadmin s oprávněním 'edit'.
 * Moderátor s 'edit' píše koncepty a posílá je ke schválení.
 */
export function canApprove(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'superadmin';
}

/** Datum a čas v časové zóně Prahy (akce spolku probíhají v ČR). */
export function formatDate(value: string | null | undefined, lang: Lang, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }) {
  if (!value) return '';
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', ...opts }).format(new Date(value));
  } catch {
    return value;
  }
}
