import { z } from 'zod';
import { MEMBER_DOCUMENT_CATEGORIES, MEMBER_DOCUMENT_PATH_RE } from '@/lib/members';

export const memberDocumentSchema = z
  .object({
    title_cs: z.string().trim().min(1).max(200),
    title_en: z.string().trim().max(200),
    category: z.enum(MEMBER_DOCUMENT_CATEGORIES),
    file_url: z.string().regex(MEMBER_DOCUMENT_PATH_RE),
    meeting_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  })
  .strict();
