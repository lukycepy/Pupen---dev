import { z } from 'zod';
import { ARTICLE_CATEGORIES, TAG_RE } from '@/lib/content';
import { httpsUrlOrNull, isoDateOrNull, slugSchema } from '@/lib/admin-content-server';

/** Pole článku, která edituje admin (WEB-004, WEB-006, WEB-047). */
export const articleFieldsSchema = z
  .object({
    slug: slugSchema.optional(),
    title_cs: z.string().trim().min(1).max(200),
    title_en: z.string().trim().max(200),
    excerpt_cs: z.string().trim().max(500),
    excerpt_en: z.string().trim().max(500),
    content_cs: z.string().max(50000),
    content_en: z.string().max(50000),
    category: z.enum(ARTICLE_CATEGORIES),
    tags: z
      .array(z.string().trim().regex(TAG_RE))
      .max(12)
      .transform((tags) => [...new Set(tags.map((t) => t.toLowerCase()))]),
    cover_image_url: httpsUrlOrNull,
    is_featured: z.boolean(),
    published_at: isoDateOrNull,
  })
  .strict();

export type ArticleFields = z.infer<typeof articleFieldsSchema>;

export const ARTICLE_ADMIN_COLUMNS =
  'id, slug, title_cs, title_en, excerpt_cs, excerpt_en, content_cs, content_en, category, tags, cover_image_url, status, is_featured, published_at, author_id, approved_by, deleted_at, created_at, updated_at';
