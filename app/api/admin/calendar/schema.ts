import { z } from 'zod';
import {
  CALENDAR_AUDIENCES,
  CALENDAR_CATEGORIES,
  CALENDAR_ROOM_KEYS,
  CALENDAR_SCOPES,
  CALENDAR_TEAMS,
  dedupeKey,
  draftToColumns,
  isValidDay,
  isValidTime,
  normalizeTags,
} from '@/lib/calendar';

const day = z.string().refine(isValidDay);
const time = z.string().refine(isValidTime).nullable();

/** Položka kalendáře z admin formuláře: datum a čas v pražském místním čase (CAL-028). */
export const entrySchema = z
  .object({
    title_cs: z.string().trim().min(1).max(200),
    title_en: z.string().trim().max(200),
    description_cs: z.string().trim().max(4000),
    description_en: z.string().trim().max(4000),
    category: z.enum(CALENDAR_CATEGORIES),
    scope: z.enum(CALENDAR_SCOPES),
    audience: z.enum(CALENDAR_AUDIENCES),
    team: z.enum(CALENDAR_TEAMS).nullable(),
    location: z.string().trim().max(200),
    room_key: z.enum(CALENDAR_ROOM_KEYS).nullable(),
    start_day: day,
    end_day: day,
    start_time: time,
    end_time: time,
    is_tentative: z.boolean(),
    is_background: z.boolean(),
    tags: z.array(z.string().max(40)).max(10),
    url: z
      .string()
      .trim()
      .max(500)
      .regex(/^(https:\/\/|\/)[^\s]*$/)
      .nullable(),
  })
  .strict()
  .refine((v) => v.end_day >= v.start_day, { path: ['end_day'] })
  .refine((v) => !(v.end_time && !v.start_time), { path: ['end_time'] });

export type EntryInput = z.infer<typeof entrySchema>;

/** Formulář → sloupce calendar_entries (včetně dedupe_key). */
export function entryColumns(input: EntryInput) {
  const time = draftToColumns({ startDay: input.start_day, endDay: input.end_day, startTime: input.start_time, endTime: input.end_time });
  return {
    title_cs: input.title_cs,
    title_en: input.title_en,
    description_cs: input.description_cs,
    description_en: input.description_en,
    category: input.category,
    scope: input.scope,
    audience: input.audience,
    team: input.team,
    location: input.location,
    room_key: input.room_key,
    ...time,
    is_tentative: input.is_tentative,
    is_background: input.is_background,
    tags: normalizeTags(input.tags),
    url: input.url || null,
    dedupe_key: dedupeKey(input.title_cs, input.start_day, input.start_time, input.scope),
  };
}

export const bulkSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(500),
    action: z.enum(['delete', 'set_category', 'set_audience', 'set_team']),
    value: z.string().max(40).nullable().optional(),
  })
  .strict();

/** Jedna položka importu po kontrole a ruční úpravě (CAL-008). */
export const importEntrySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    start_day: day,
    end_day: day,
    start_time: time,
    end_time: time,
    category: z.enum(CALENDAR_CATEGORIES),
    room_key: z.enum(CALENDAR_ROOM_KEYS).nullable(),
    location: z.string().trim().max(200),
    is_tentative: z.boolean(),
    is_background: z.boolean(),
    source_page: z.number().int().min(1).max(10000).nullable(),
    source_text: z.string().max(400),
    external_uid: z.string().max(300).nullable(),
  })
  .strict()
  .refine((v) => v.end_day >= v.start_day, { path: ['end_day'] });

export const importOptionsSchema = z
  .object({
    source_label: z.string().trim().min(1).max(200),
    category: z.union([z.enum(CALENDAR_CATEGORIES), z.literal('auto')]),
    scope: z.enum(CALENDAR_SCOPES),
  })
  .strict();

export const importCommitSchema = z
  .object({
    source_label: z.string().trim().min(1).max(200),
    scope: z.enum(CALENDAR_SCOPES),
    audience: z.enum(CALENDAR_AUDIENCES),
    supersede_import_id: z.string().uuid().nullable(),
    entries: z.array(importEntrySchema).min(1).max(1000),
  })
  .strict();
