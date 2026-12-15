import { z } from 'zod';
import { isValidDay } from '@/lib/calendar';
import { INTERACTION_KINDS, PARTNER_KINDS, PARTNER_STAGES, PARTNER_TIERS } from '@/lib/partners';

const day = z.string().refine(isValidDay).nullable();
const https = z.string().trim().url().startsWith('https://').max(1000).nullable();

export const orgSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    ico: z.string().regex(/^[0-9]{8}$/).nullable(),
    dic: z.string().trim().toUpperCase().regex(/^[A-Z]{2}[0-9A-Z]{2,12}$/).nullable(),
    address: z.string().trim().max(400),
    website: z.string().trim().url().regex(/^https?:\/\//).max(1000).nullable(),
    kind: z.enum(PARTNER_KINDS),
    stage: z.enum(PARTNER_STAGES),
    notes: z.string().max(8000),
    owner_id: z.string().uuid().nullable(),
    next_followup_on: day,
    followup_note: z.string().trim().max(500),
    is_public: z.boolean(),
    public_tier: z.enum(PARTNER_TIERS),
    logo_url: https,
    public_url: https,
    public_text_cs: z.string().trim().max(600),
    public_text_en: z.string().trim().max(600),
    public_position: z.number().int().min(-10000).max(10000),
  })
  .strict();

export const contactSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    role: z.string().trim().max(200),
    email: z.string().trim().email().max(254).nullable(),
    phone: z.string().trim().regex(/^[0-9 +()-]{6,30}$/).nullable(),
    note: z.string().trim().max(1000),
  })
  .strict();

export const interactionSchema = z
  .object({ kind: z.enum(INTERACTION_KINDS), happened_on: z.string().refine(isValidDay), summary: z.string().trim().min(1).max(4000) })
  .strict();

export const contractSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    value_czk: z.number().min(0).max(9_999_999_999).nullable(),
    starts_on: day,
    ends_on: day,
    renewal_notice_days: z.number().int().min(1).max(365),
    file_path: z.string().regex(/^[0-9]{4}\/[0-9a-f-]{36}\.pdf$/).nullable(),
    notes: z.string().trim().max(2000),
  })
  .strict()
  .refine((c) => !c.starts_on || !c.ends_on || c.ends_on >= c.starts_on, { path: ['ends_on'] });

export const pageSchema = z
  .object({
    intro_cs: z.string().trim().max(4000),
    intro_en: z.string().trim().max(4000),
    offer_cs: z.string().trim().max(4000),
    offer_en: z.string().trim().max(4000),
    media_kit_url: https,
    contact_email: z.string().trim().email().max(254).nullable(),
  })
  .strict();
