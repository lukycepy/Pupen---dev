import { z } from 'zod';
import { OPTION_ID_RE, QUESTION_TYPES, RESERVED_OPTION_IDS, VOTING_LIMITS, VOTING_SESSION_STATUSES } from '@/lib/voting';

export const sessionSchema = z
  .object({
    title_cs: z.string().trim().min(1).max(VOTING_LIMITS.sessionTitle),
    title_en: z.string().trim().max(VOTING_LIMITS.sessionTitle),
    description_cs: z.string().trim().max(VOTING_LIMITS.description),
    description_en: z.string().trim().max(VOTING_LIMITS.description),
    starts_at: z.string().datetime({ offset: true }).nullable(),
    quorum_required: z.number().int().min(0).max(VOTING_LIMITS.quorumMax),
  })
  .strict();

export const sessionPatchSchema = sessionSchema.partial().extend({ status: z.enum(VOTING_SESSION_STATUSES).optional() }).strict();

const optionSchema = z
  .object({
    id: z
      .string()
      .regex(OPTION_ID_RE)
      .refine((id) => !(RESERVED_OPTION_IDS as readonly string[]).includes(id)),
    label_cs: z.string().trim().min(1).max(VOTING_LIMITS.optionLabel),
    label_en: z.string().trim().max(VOTING_LIMITS.optionLabel),
  })
  .strict();

export const questionSchema = z
  .object({
    sort_order: z.number().int().min(0).max(10000),
    title_cs: z.string().trim().min(1).max(VOTING_LIMITS.title),
    title_en: z.string().trim().max(VOTING_LIMITS.title),
    description_cs: z.string().trim().max(VOTING_LIMITS.description),
    description_en: z.string().trim().max(VOTING_LIMITS.description),
    question_type: z.enum(QUESTION_TYPES),
    options: z.array(optionSchema).max(VOTING_LIMITS.options),
    max_choices: z.number().int().min(1).max(VOTING_LIMITS.options),
    is_secret: z.boolean(),
  })
  .strict()
  .transform((q) => (q.question_type === 'yes_no_abstain' ? { ...q, options: [], max_choices: 1 } : q))
  .refine((q) => q.question_type === 'yes_no_abstain' || q.options.length >= 2)
  .refine((q) => new Set(q.options.map((o) => o.id)).size === q.options.length)
  .transform((q) => ({
    ...q,
    max_choices: q.question_type === 'multiple_choice' ? Math.min(q.max_choices, q.options.length) : 1,
  }));

/** Povolené přechody stavu schůze. */
export const SESSION_TRANSITIONS: Record<string, string[]> = {
  draft: ['active'],
  active: ['closed'],
  closed: ['active', 'archived'],
  archived: ['closed'],
};
