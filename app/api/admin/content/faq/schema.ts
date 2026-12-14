import { z } from 'zod';
import { FAQ_CATEGORIES } from '@/lib/content';

export const faqSchema = z
  .object({
    category: z.enum(FAQ_CATEGORIES),
    question_cs: z.string().trim().min(1).max(300),
    question_en: z.string().trim().max(300),
    answer_cs: z.string().trim().min(1).max(5000),
    answer_en: z.string().trim().max(5000),
    position: z.number().int().min(0).max(10000),
    is_published: z.boolean(),
  })
  .strict();

export const FAQ_COLUMNS = 'id, category, question_cs, question_en, answer_cs, answer_en, position, is_published, created_at, updated_at';
