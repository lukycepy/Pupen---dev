import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { EVENT_STATUSES, EVENT_TYPES, EVENT_VISIBILITIES } from '@/lib/content';
import { httpsUrlOrNull, slugSchema } from '@/lib/admin-content-server';
import { CUSTOM_FIELD_TYPES, DEFAULT_RETENTION_DAYS, DOMAIN_RE, GUESTS_MAX, PAYMENT_DUE_DAYS_MAX, REGISTRATION_LIMITS as RL, VS_PREFIX_RE } from '@/lib/registrations';
import { isValidIban } from '@/lib/spayd';

const httpsOrEmpty = z.string().trim().max(500).regex(/^(https:\/\/[^\s]+)?$/);
/** Pravidla registrace (migrace 019): vše volitelné, prázdný objekt = žádná pravidla. */
export const registrationRulesSchema = z
  .object({
    early_access_hours: z.number().int().min(1).max(720).optional(),
    email_domains: z.array(z.string().trim().toLowerCase().regex(DOMAIN_RE)).max(20).optional(),
    max_guests: z.number().int().min(1).max(GUESTS_MAX).optional(),
    team: z.object({ min: z.number().int().min(2).max(GUESTS_MAX + 1), max: z.number().int().min(2).max(GUESTS_MAX + 1) }).strict().refine((t) => t.min <= t.max).optional(),
    require_photo_consent: z.literal(true).optional(),
    require_code: z.literal(true).optional(),
    confirm_hours: z.number().int().min(1).max(720).optional(),
    refund: z
      .object({
        full_hours: z.number().int().min(0).max(8760).optional(),
        partial_hours: z.number().int().min(0).max(8760).optional(),
        partial_percent: z.number().int().min(1).max(99).optional(),
      })
      .strict()
      .refine((r) => (r.partial_hours === undefined) === (r.partial_percent === undefined))
      .optional(),
    online: z.literal(true).optional(),
  })
  .strict();

const price = z.number().min(0).max(RL.price).multipleOf(0.01);

/** Vlastní pole přihlášky (EVT-008). */
export const customFieldSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
    label_cs: z.string().trim().min(1).max(RL.label),
    label_en: z.string().trim().max(RL.label),
    type: z.enum(CUSTOM_FIELD_TYPES),
    required: z.boolean(),
    options: z.array(z.string().trim().min(1).max(RL.option)).max(RL.options),
  })
  .strict()
  .refine((f) => f.type !== 'select' || f.options.length > 0, { path: ['options'] });

/** Pole akce editovaná v adminu (EVT-001, EVT-042, EVT-045, EVT-048, EVT-058). */
export const eventFieldsSchema = z
  .object({
    slug: slugSchema.optional(),
    title_cs: z.string().trim().min(1).max(200),
    title_en: z.string().trim().max(200),
    description_cs: z.string().max(20000),
    description_en: z.string().max(20000),
    event_type: z.enum(EVENT_TYPES),
    location_name: z.string().trim().max(200),
    location_address: z.string().trim().max(300),
    location_instructions_cs: z.string().trim().max(2000),
    location_instructions_en: z.string().trim().max(2000),
    map_links: z
      .object({
        lat: z.number().min(-90).max(90).nullable(),
        lng: z.number().min(-180).max(180).nullable(),
        mapy_cz: httpsOrEmpty,
        google_maps: httpsOrEmpty,
        osm: httpsOrEmpty,
      })
      .strict()
      .refine((m) => (m.lat === null) === (m.lng === null)),
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }).nullable(),
    capacity: z.number().int().min(1).max(100000).nullable(),
    cover_image_url: httpsUrlOrNull,
    status: z.enum(EVENT_STATUSES),
    visibility: z.enum(EVENT_VISIBILITIES),
    is_featured: z.boolean(),
    co_organizers: z
      .array(z.object({ name: z.string().trim().min(1).max(120), url: httpsOrEmpty }).strict())
      .max(10),
    lessons_learned: z.string().max(20000),
    // Modul 3: registrace a vstupenky. Výchozí stav vypnuto (CUST-001).
    registration_enabled: z.boolean().default(false),
    registration_opens_at: z.string().datetime({ offset: true }).nullable().default(null),
    registration_closes_at: z.string().datetime({ offset: true }).nullable().default(null),
    price_czk: price.default(0),
    price_member_czk: price.nullable().default(null),
    payment_iban: z
      .string()
      .transform((v) => v.replace(/\s+/g, '').toUpperCase())
      .refine((v) => v === '' || isValidIban(v))
      .transform((v) => v || null)
      .nullable()
      .default(null),
    payment_vs_prefix: z.string().regex(VS_PREFIX_RE).nullable().default(null),
    waitlist_enabled: z.boolean().default(true),
    custom_fields: z
      .array(customFieldSchema)
      .max(RL.fields)
      .refine((list) => new Set(list.map((f) => f.id)).size === list.length)
      .default([]),
    registration_retention_days: z.number().int().min(RL.retentionMin).max(RL.retentionMax).default(DEFAULT_RETENTION_DAYS),
    // EVT-030: e-mailové připomínky 24 h a 2 h předem; EVT-017: storno nezaplacených po X dnech. Obojí výchozí vypnuto.
    reminders_enabled: z.boolean().default(false),
    payment_due_days: z.number().int().min(1).max(PAYMENT_DUE_DAYS_MAX).nullable().default(null),
    registration_rules: registrationRulesSchema.default({}),
    // EVT-060: odkaz na online akci, vidí ho jen potvrzený účastník na vstupence.
    online_url: httpsUrlOrNull.default(null),
    // EVT-056 počasí u venkovní akce, EVT-031 dotazník 24 h po akci. Obojí výchozí vypnuto.
    outdoor: z.boolean().default(false),
    feedback_enabled: z.boolean().default(false),
  })
  .strict()
  .refine((e) => !e.ends_at || Date.parse(e.ends_at) >= Date.parse(e.starts_at), { path: ['ends_at'] })
  .refine((e) => !e.registration_opens_at || !e.registration_closes_at || Date.parse(e.registration_closes_at) >= Date.parse(e.registration_opens_at), {
    path: ['registration_closes_at'],
  })
  // Placená akce potřebuje účet pro QR platbu (EVT-016).
  .refine((e) => !e.registration_enabled || (e.price_czk === 0 && !e.price_member_czk) || !!e.payment_iban, { path: ['payment_iban'], message: 'iban_required' });

export type EventFields = z.infer<typeof eventFieldsSchema>;

/** Kód chyby validace akce pro UI: chybějící IBAN u placené registrace má vlastní hlášku. */
export function eventFieldsErrorCode(error: z.ZodError): string {
  return error.issues.some((i) => i.message === 'iban_required') ? 'iban_required' : 'invalid_input';
}

export const EVENT_ADMIN_COLUMNS =
  'id, slug, title_cs, title_en, description_cs, description_en, event_type, location_name, location_address, location_instructions_cs, location_instructions_en, map_links, starts_at, ends_at, capacity, cover_image_url, status, visibility, private_token, is_featured, co_organizers, series_id, lessons_learned, deleted_at, created_by, created_at, updated_at, registration_enabled, registration_opens_at, registration_closes_at, price_czk, price_member_czk, payment_iban, payment_vs_prefix, waitlist_enabled, custom_fields, registration_retention_days, reminders_enabled, payment_due_days, registration_rules, online_url, outdoor, feedback_enabled';

/** Tajný token neveřejné akce (EVT-037): 32 bajtů, base64url. */
export function newPrivateToken() {
  return randomBytes(32).toString('base64url');
}
