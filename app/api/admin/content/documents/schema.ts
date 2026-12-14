import { z } from 'zod';
import { DOCUMENT_CATEGORIES } from '@/lib/content';

export const documentSchema = z
  .object({
    title_cs: z.string().trim().min(1).max(200),
    title_en: z.string().trim().max(200),
    description_cs: z.string().trim().max(1000),
    description_en: z.string().trim().max(1000),
    category: z.enum(DOCUMENT_CATEGORIES),
    file_url: z.string().trim().max(500).regex(/^https:\/\/[^\s]+$/),
    year: z.number().int().min(1990).max(2100).nullable(),
    position: z.number().int().min(0).max(10000),
    is_published: z.boolean(),
  })
  .strict();

export const DOCUMENT_COLUMNS = 'id, title_cs, title_en, description_cs, description_en, category, file_url, year, position, is_published, created_at, updated_at';
