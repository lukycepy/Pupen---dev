import { z } from 'zod';
import { POLL_AUDIENCES, POLL_KINDS, POLL_MAX_OPTIONS, POLL_RESULTS, POLL_STATUSES, POLL_VOTE_MODES } from '@/lib/polls';

const iso = z.string().datetime({ offset: true }).nullable();

export const optionSchema = z
  .object({
    id: z.string().uuid().optional(),
    label_cs: z.string().trim().min(1).max(200),
    label_en: z.string().trim().max(200),
    image_url: z.string().trim().url().startsWith('https://').max(1000).nullable(),
    starts_at: iso,
    ends_at: iso,
  })
  .strict()
  .refine((o) => !o.starts_at || !o.ends_at || o.ends_at > o.starts_at);

export const pollSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80),
    title_cs: z.string().trim().min(1).max(200),
    title_en: z.string().trim().max(200),
    description_cs: z.string().trim().max(4000),
    description_en: z.string().trim().max(4000),
    kind: z.enum(POLL_KINDS),
    audience: z.enum(POLL_AUDIENCES),
    vote_mode: z.enum(POLL_VOTE_MODES),
    multiple: z.boolean(),
    max_choices: z.number().int().min(1).max(20),
    results_visibility: z.enum(POLL_RESULTS),
    status: z.enum(POLL_STATUSES),
    opens_at: iso,
    closes_at: iso,
    options: z.array(optionSchema).min(2).max(POLL_MAX_OPTIONS),
  })
  .strict()
  .refine((p) => !p.opens_at || !p.closes_at || p.closes_at > p.opens_at, { path: ['closes_at'] })
  .refine((p) => p.kind !== 'scale' || !p.multiple, { path: ['multiple'] })
  .refine((p) => p.kind !== 'date' || p.options.every((o) => !!o.starts_at), { path: ['options'] })
  .refine((p) => p.kind !== 'photo' || p.options.every((o) => !!o.image_url), { path: ['options'] });

export type PollInput = z.infer<typeof pollSchema>;

export function pollColumns(input: PollInput) {
  const { options: _options, ...rest } = input;
  void _options;
  return { ...rest, max_choices: rest.multiple ? Math.min(rest.max_choices, input.options.length) : 1 };
}
