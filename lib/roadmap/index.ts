import { getServerSupabase } from '@/lib/supabase-server';
import { CHANGE_AREAS, CHANGE_TYPES, type ChangeArea, type ChangeType } from '@/lib/changelog';

export const ROADMAP_STATUSES = ['planned', 'in_progress', 'testing', 'done'] as const;
export type RoadmapStatus = (typeof ROADMAP_STATUSES)[number];
/** Stavy zobrazované ve veřejné roadmapě (done z ní mizí → changelog). */
export const ROADMAP_ACTIVE: readonly RoadmapStatus[] = ['planned', 'in_progress', 'testing'];

export type RoadmapCategory = {
  id: string;
  slug: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  changelog_area: ChangeArea;
  sort_order: number;
  is_active: boolean;
};

export type RoadmapItem = {
  id: string;
  category_id: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  status: RoadmapStatus;
  progress: number;
  sort_order: number;
  is_public: boolean;
  auto_sync?: boolean;
  changelog_entry_id: string | null;
  completed_at: string | null;
  updated_at: string;
};

export type PublicRoadmapItem = { id: string; title: string; description: string; status: Exclude<RoadmapStatus, 'done'>; progress: number };
export type PublicRoadmapCategory = { id: string; slug: string; title: string; description: string; items: PublicRoadmapItem[]; progress: number };
export type PublicRoadmap = {
  categories: PublicRoadmapCategory[];
  stats: { planned: number; inProgress: number; testing: number; total: number; overallProgress: number; doneCount: number };
};

const pick = (lang: 'cs' | 'en', cs: string, en: string) => (lang === 'en' && en.trim() ? en : cs);
const avg = (values: number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0);

/** Veřejná roadmapa: aktivní kategorie s neukončenými veřejnými položkami. Při chybě DB vrací null. */
export async function loadPublicRoadmap(lang: 'cs' | 'en'): Promise<PublicRoadmap | null> {
  try {
    const supabase = getServerSupabase();
    const signal = AbortSignal.timeout(5000);
    const [cats, items, done] = await Promise.all([
      supabase.from('roadmap_categories').select('*').eq('is_active', true).order('sort_order').abortSignal(signal),
      supabase.from('roadmap_items').select('*').eq('is_public', true).in('status', [...ROADMAP_ACTIVE]).order('sort_order').abortSignal(signal),
      supabase.from('roadmap_items').select('id', { count: 'exact', head: true }).eq('is_public', true).eq('status', 'done').abortSignal(signal),
    ]);
    if (cats.error || items.error) throw cats.error || items.error;
    const itemRows = (items.data || []) as RoadmapItem[];
    const categories = ((cats.data || []) as RoadmapCategory[])
      .map((c) => {
        const list = itemRows.filter((i) => i.category_id === c.id);
        return {
          id: c.id,
          slug: c.slug,
          title: pick(lang, c.title_cs, c.title_en),
          description: pick(lang, c.description_cs, c.description_en),
          progress: avg(list.map((i) => i.progress)),
          items: list.map((i) => ({
            id: i.id,
            title: pick(lang, i.title_cs, i.title_en),
            description: pick(lang, i.description_cs, i.description_en),
            status: i.status as PublicRoadmapItem['status'],
            progress: i.progress,
          })),
        };
      })
      .filter((c) => c.items.length > 0);
    const visible = categories.flatMap((c) => c.items);
    return {
      categories,
      stats: {
        planned: visible.filter((i) => i.status === 'planned').length,
        inProgress: visible.filter((i) => i.status === 'in_progress').length,
        testing: visible.filter((i) => i.status === 'testing').length,
        total: visible.length,
        overallProgress: avg(visible.map((i) => i.progress)),
        doneCount: done.count || 0,
      },
    };
  } catch (error) {
    console.error('[roadmap] load failed', error instanceof Error ? error.message : error);
    return null;
  }
}

export function parseCategoryInput(body: Record<string, unknown>, mode: 'create' | 'update') {
  const row: Partial<Omit<RoadmapCategory, 'id'>> = {};
  if (mode === 'create' || 'slug' in body) {
    const slug = String(body.slug ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 63);
    if (!slug) return { ok: false as const, error: 'INVALID_SLUG' };
    row.slug = slug;
  }
  if (mode === 'create' || 'title_cs' in body) {
    const t = String(body.title_cs ?? '').trim();
    if (!t || t.length > 120) return { ok: false as const, error: 'INVALID_TITLE' };
    row.title_cs = t;
  }
  for (const k of ['title_en', 'description_cs', 'description_en'] as const) if (k in body) row[k] = String(body[k] ?? '').trim().slice(0, k === 'title_en' ? 120 : 500);
  if ('changelog_area' in body) {
    const a = String(body.changelog_area);
    if (!(CHANGE_AREAS as readonly string[]).includes(a)) return { ok: false as const, error: 'INVALID_AREA' };
    row.changelog_area = a as ChangeArea;
  }
  if ('sort_order' in body) row.sort_order = Math.round(Number(body.sort_order) || 0);
  if ('is_active' in body) row.is_active = body.is_active !== false;
  return { ok: true as const, row };
}

export function parseItemInput(body: Record<string, unknown>, mode: 'create' | 'update') {
  const row: Partial<Omit<RoadmapItem, 'id' | 'changelog_entry_id' | 'completed_at' | 'updated_at'>> = {};
  if (mode === 'create' || 'category_id' in body) {
    const c = String(body.category_id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(c)) return { ok: false as const, error: 'INVALID_CATEGORY' };
    row.category_id = c;
  }
  if (mode === 'create' || 'title_cs' in body) {
    const t = String(body.title_cs ?? '').trim();
    if (!t || t.length > 160) return { ok: false as const, error: 'INVALID_TITLE' };
    row.title_cs = t;
  }
  for (const k of ['title_en', 'description_cs', 'description_en'] as const) if (k in body) row[k] = String(body[k] ?? '').trim().slice(0, k === 'title_en' ? 160 : 1000);
  if ('status' in body) {
    const s = String(body.status);
    if (!(ROADMAP_STATUSES as readonly string[]).includes(s)) return { ok: false as const, error: 'INVALID_STATUS' };
    row.status = s as RoadmapStatus;
  }
  if ('progress' in body) {
    const p = Math.round(Number(body.progress));
    if (!Number.isFinite(p) || p < 0 || p > 100) return { ok: false as const, error: 'INVALID_PROGRESS' };
    row.progress = p;
  }
  if ('sort_order' in body) row.sort_order = Math.round(Number(body.sort_order) || 0);
  if ('is_public' in body) row.is_public = body.is_public !== false;
  if ('auto_sync' in body) row.auto_sync = body.auto_sync !== false;
  return { ok: true as const, row };
}

export type ChangelogEntryInput = {
  text_cs: string;
  text_en: string;
  type: ChangeType;
  area: ChangeArea | null;
  access: 'public' | 'member' | 'admin';
  href: string | null;
  version: string | null;
  entry_date?: string;
  is_published?: boolean;
};

export function parseEntryInput(body: Record<string, unknown>): { ok: true; row: ChangelogEntryInput } | { ok: false; error: string } {
  const text_cs = String(body.text_cs ?? '').trim();
  if (!text_cs || text_cs.length > 500) return { ok: false, error: 'INVALID_TEXT' };
  const text_en = String(body.text_en ?? '').trim().slice(0, 500);
  const type = (CHANGE_TYPES as readonly string[]).includes(String(body.type)) ? (String(body.type) as ChangeType) : 'added';
  const area = (CHANGE_AREAS as readonly string[]).includes(String(body.area)) ? (String(body.area) as ChangeArea) : null;
  const access = body.access === 'member' || body.access === 'admin' ? body.access : 'public';
  const hrefRaw = String(body.href ?? '').trim();
  if (hrefRaw && (!hrefRaw.startsWith('/') || hrefRaw.startsWith('//') || hrefRaw.length > 200)) return { ok: false, error: 'INVALID_HREF' };
  const versionRaw = String(body.version ?? '').trim();
  if (versionRaw && !/^v\d+\.\d+\.\d+$/.test(versionRaw)) return { ok: false, error: 'INVALID_VERSION' };
  const dateRaw = String(body.entry_date ?? '').trim();
  if (dateRaw && !/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) return { ok: false, error: 'INVALID_DATE' };
  return {
    ok: true,
    row: {
      text_cs,
      text_en,
      type,
      area,
      access,
      href: hrefRaw || null,
      version: versionRaw || null,
      ...(dateRaw ? { entry_date: dateRaw } : {}),
      ...('is_published' in body ? { is_published: body.is_published !== false } : {}),
    },
  };
}
