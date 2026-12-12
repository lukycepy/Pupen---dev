import { z } from 'zod';

export const EDITORIAL_STATUSES = ['idea', 'draft', 'review', 'scheduled', 'published'] as const;
export type EditorialStatus = (typeof EDITORIAL_STATUSES)[number];
export const EDITORIAL_KINDS = ['article', 'newsletter', 'event', 'video', 'other'] as const;
export const SOCIAL_PLATFORMS = ['instagram', 'facebook', 'linkedin'] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

/** Praktické limity délky textu jednotlivých sítí. */
export const PLATFORM_LIMITS: Record<SocialPlatform, number> = { instagram: 2200, facebook: 5000, linkedin: 3000 };
export const MAX_HASHTAGS: Record<SocialPlatform, number> = { instagram: 30, facebook: 30, linkedin: 30 };

const optText = (n: number) => z.preprocess((v) => (v === '' || v == null ? null : v), z.string().trim().max(n).nullable());
const optDate = z.preprocess((v) => (v === '' || v == null ? null : v), z.string().max(40).nullable());

export const editorialItemInput = z.object({
  title: z.string().trim().min(2).max(300),
  kind: z.enum(EDITORIAL_KINDS),
  status: z.enum(EDITORIAL_STATUSES),
  publish_at: optDate,
  author_name: optText(160),
  owner_email: optText(320),
  notes: optText(5000),
  ref_url: optText(1000),
});

export const socialPostInput = z.object({
  editorial_item_id: z.preprocess((v) => (v === '' || v == null ? null : v), z.string().uuid().nullable()),
  platforms: z.array(z.enum(SOCIAL_PLATFORMS)).min(1).max(3),
  body: z.string().max(5000).default(''),
  hashtags: z.union([z.array(z.string()), z.string()]).default([]),
  media_url: optText(1000),
  status: z.enum(EDITORIAL_STATUSES),
  scheduled_at: optDate,
  published_url: optText(1000),
  author_name: optText(160),
});

/** „#Pupen, czu  #FAPPZ“ → ['pupen', 'czu', 'fappz'] (bez duplicit, jen písmena/číslice/_). */
export function normalizeHashtags(input: string[] | string): string[] {
  const raw = Array.isArray(input) ? input : String(input || '').split(/[\s,;]+/);
  const out: string[] = [];
  for (const h of raw) {
    const v = String(h || '').replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 60);
    if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out.slice(0, 30);
}

/** Varování k příspěvku (délka textu, počet hashtagů, chybějící datum u naplánovaného). */
export function validateSocialPost(p: { platforms: SocialPlatform[]; body: string; hashtags: string[]; status: EditorialStatus; scheduled_at: string | null }) {
  const issues: string[] = [];
  const full = `${p.body}${p.hashtags.length ? `\n\n${p.hashtags.map((h) => `#${h}`).join(' ')}` : ''}`;
  for (const pl of p.platforms) {
    if (full.length > PLATFORM_LIMITS[pl]) issues.push(`TOO_LONG_${pl.toUpperCase()}`);
    if (p.hashtags.length > MAX_HASHTAGS[pl]) issues.push(`TOO_MANY_HASHTAGS_${pl.toUpperCase()}`);
  }
  if (p.status === 'scheduled' && !p.scheduled_at) issues.push('MISSING_SCHEDULE');
  return issues;
}

export type PlannerEntry = {
  id: string;
  source: 'editorial' | 'social' | 'newsletter' | 'news';
  title: string;
  status: EditorialStatus;
  date: string | null;
  kind: string;
  platforms?: string[];
  author?: string | null;
  readOnly?: boolean;
};

/** Sjednocený přehled pro kalendář/kanban: vlastní položky + příspěvky + newslettery a novinky z ostatních modulů. */
export function buildPlannerEntries(input: {
  items: Array<{ id: string; title: string; kind: string; status: EditorialStatus; publish_at: string | null; author_name: string | null }>;
  posts: Array<{ id: string; body: string; platforms: string[]; status: EditorialStatus; scheduled_at: string | null; published_at: string | null; author_name: string | null }>;
  drafts?: Array<{ id: string; subject: string; status: string | null; updated_at: string | null }>;
  campaigns?: Array<{ id: string; subject: string; sent_at: string | null }>;
  news?: Array<{ id: string; title: string; published_at: string | null }>;
}): PlannerEntry[] {
  const now = Date.now();
  const out: PlannerEntry[] = [
    ...input.items.map((i) => ({ id: i.id, source: 'editorial' as const, title: i.title, status: i.status, date: i.publish_at, kind: i.kind, author: i.author_name })),
    ...input.posts.map((p) => ({
      id: p.id,
      source: 'social' as const,
      title: p.body.split('\n')[0].slice(0, 80) || '—',
      status: p.status,
      date: p.published_at || p.scheduled_at,
      kind: 'social',
      platforms: p.platforms,
      author: p.author_name,
    })),
    ...(input.drafts || []).filter((d) => d.status !== 'sent').map((d) => ({ id: d.id, source: 'newsletter' as const, title: d.subject, status: 'draft' as const, date: null, kind: 'newsletter', readOnly: true })),
    ...(input.campaigns || []).map((c) => ({ id: c.id, source: 'newsletter' as const, title: c.subject, status: 'published' as const, date: c.sent_at, kind: 'newsletter', readOnly: true })),
    ...(input.news || []).map((n) => ({
      id: n.id,
      source: 'news' as const,
      title: n.title,
      status: (n.published_at && Date.parse(n.published_at) <= now ? 'published' : n.published_at ? 'scheduled' : 'draft') as EditorialStatus,
      date: n.published_at,
      kind: 'article',
      readOnly: true,
    })),
  ];
  return out.sort((a, b) => (a.date ? Date.parse(a.date) : Infinity) - (b.date ? Date.parse(b.date) : Infinity));
}
