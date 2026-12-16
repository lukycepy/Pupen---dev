import { z } from 'zod';
import { ATTACHMENTS_MAX, OPTION_ID_RE, PROPOSAL_QUESTION_TYPES, QUESTION_TYPES, RESERVED_OPTION_IDS, VOTING_GROUPS, VOTING_LIMITS, VOTING_SESSION_STATUSES } from '@/lib/voting';

export const sessionSchema = z
  .object({
    title_cs: z.string().trim().min(1).max(VOTING_LIMITS.sessionTitle),
    title_en: z.string().trim().max(VOTING_LIMITS.sessionTitle),
    description_cs: z.string().trim().max(VOTING_LIMITS.description),
    description_en: z.string().trim().max(VOTING_LIMITS.description),
    starts_at: z.string().datetime({ offset: true }).nullable(),
    quorum_required: z.number().int().min(0).max(VOTING_LIMITS.quorumMax),
    allow_member_proposals: z.boolean().optional(),
    /** VOT-008: upozornit nehlasující 24 h před koncem okna bodu (CUST-001: výchozí false). */
    remind_non_voters: z.boolean().optional(),
    /** VOT-023: povolit plné moci (CUST-001: výchozí false). */
    allow_proxies: z.boolean().optional(),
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
    /** VOT-007: volitelné časové okno (automatické otevření a uzavření řeší cron /api/cron/voting). */
    opens_at: z.string().datetime({ offset: true }).nullable().default(null),
    closes_at: z.string().datetime({ offset: true }).nullable().default(null),
    /** VOT-026: změna hlasu do uzavření, jen u veřejného hlasování (CUST-001: výchozí false). */
    allow_vote_change: z.boolean().default(false),
    /** VOT-024: přílohy bodu = odkazy na interní dokumenty členů. */
    attachments: z.array(z.object({ document_id: z.string().uuid() }).strict()).max(ATTACHMENTS_MAX).default([]),
    audience_group: z.enum(VOTING_GROUPS).nullable().default(null),
    discussion_enabled: z.boolean().default(false),
  })
  .strict()
  .refine((q) => !q.opens_at || !q.closes_at || Date.parse(q.closes_at) > Date.parse(q.opens_at))
  .transform((q) => ({ ...q, allow_vote_change: q.is_secret ? false : q.allow_vote_change }))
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
  // Přerušení a obnovení jdou přes /control (action pause / resume), tady jen uzavření.
  active: ['closed'],
  paused: ['closed'],
  closed: ['active', 'archived'],
  archived: ['closed'],
};

export const insertPositionSchema = z.enum(['end', 'next']);

/** Úprava návrhu při schválení (vše volitelné; chybějící pole se převezmou z návrhu). */
export const proposalApproveSchema = z
  .object({
    action: z.literal('approve'),
    position: insertPositionSchema.default('end'),
    edit: z
      .object({
        title_cs: z.string().trim().min(1).max(VOTING_LIMITS.title),
        title_en: z.string().trim().max(VOTING_LIMITS.title),
        description_cs: z.string().trim().max(VOTING_LIMITS.description),
        description_en: z.string().trim().max(VOTING_LIMITS.description),
        is_secret: z.boolean(),
      })
      .partial()
      .strict()
      .optional(),
  })
  .strict();

export const proposalRejectSchema = z.object({ action: z.literal('reject'), reason: z.string().trim().max(VOTING_LIMITS.annulReason).optional() }).strict();

/** Členský návrh bodu: možnosti jen jako texty, id generuje server. */
export const memberProposalSchema = z
  .object({
    title_cs: z.string().trim().min(3).max(VOTING_LIMITS.title),
    description_cs: z.string().trim().max(VOTING_LIMITS.description).default(''),
    question_type: z.enum(PROPOSAL_QUESTION_TYPES),
    options: z.array(z.string().trim().min(1).max(VOTING_LIMITS.optionLabel)).max(VOTING_LIMITS.options),
    max_choices: z.number().int().min(1).max(VOTING_LIMITS.options).default(1),
    is_secret: z.boolean(),
  })
  .strict()
  .refine((p) => p.question_type === 'yes_no_abstain' || p.options.length >= 2)
  .refine((p) => new Set(p.options.map((o) => o.toLowerCase())).size === p.options.length);
