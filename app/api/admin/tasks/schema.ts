import { z } from 'zod';
import { isValidDay } from '@/lib/calendar';
import { TASK_PRIORITIES, TASK_STATUSES, TASK_TEAMS } from '@/lib/tasks';

export const taskSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(8000),
    status: z.enum(TASK_STATUSES),
    priority: z.enum(TASK_PRIORITIES),
    due_date: z.string().refine(isValidDay).nullable(),
    team: z.enum(TASK_TEAMS).nullable(),
    event_id: z.string().uuid().nullable(),
    assignees: z.array(z.string().uuid()).max(10),
  })
  .strict();

/** Přesun karty na Kanbanu (ADM-012): jen sloupec a pořadí. */
export const moveSchema = z.object({ status: z.enum(TASK_STATUSES), position: z.number().finite() }).strict();

export const noteSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    body: z.string().max(50000),
    is_pinned: z.boolean(),
    /** updated_at, ze kterého editor vycházel (ochrana proti přepsání cizí změny). */
    base_updated_at: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict();
