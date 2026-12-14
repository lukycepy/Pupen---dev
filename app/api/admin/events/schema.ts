import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { EVENT_STATUSES, EVENT_TYPES, EVENT_VISIBILITIES } from '@/lib/content';
import { httpsUrlOrNull, slugSchema } from '@/lib/admin-content-server';

const httpsOrEmpty = z.string().trim().max(500).regex(/^(https:\/\/[^\s]+)?$/);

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
  })
  .strict()
  .refine((e) => !e.ends_at || Date.parse(e.ends_at) >= Date.parse(e.starts_at), { path: ['ends_at'] });

export type EventFields = z.infer<typeof eventFieldsSchema>;

export const EVENT_ADMIN_COLUMNS =
  'id, slug, title_cs, title_en, description_cs, description_en, event_type, location_name, location_address, location_instructions_cs, location_instructions_en, map_links, starts_at, ends_at, capacity, cover_image_url, status, visibility, private_token, is_featured, co_organizers, series_id, lessons_learned, deleted_at, created_by, created_at, updated_at';

/** Tajný token neveřejné akce (EVT-037): 32 bajtů, base64url. */
export function newPrivateToken() {
  return randomBytes(32).toString('base64url');
}
