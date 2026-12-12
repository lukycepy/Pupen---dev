import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { stripHtmlToText } from '@/lib/richtext-shared';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://pupen.org').replace(/\/+$/, '');
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const CACHE = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

type Row = {
  id: string; title: string; title_en: string | null; category: string | null; date: string | null; end_date: string | null; time: string | null;
  location: string | null; location_en: string | null; image_url: string | null; description: string | null; description_en: string | null; capacity: number | null;
};

const clampInt = (v: string | null, min: number, max: number, def: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.trunc(n))) : def;
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/**
 * GET /api/public/v1/events – veřejný read-only program akcí.
 * Parametry: page (od 1), limit (1–100, výchozí 20), upcoming=true, lang=cs|en, category.
 * Vrací jen zveřejněné, nearchivované a nečlenské akce; žádné kapacity registrací ani osobní údaje.
 */
export async function GET(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'public_api');
  if (moduleBlocked) return moduleBlocked;

  const rl = await rateLimit({ bucket: 'public_api_events', key: getClientIp(req) || 'unknown', windowMs: 60_000, max: 120 });
  if (!rl.ok) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429, headers: { ...CORS, 'Retry-After': '60' } });
  try {
    const url = new URL(req.url);
    const page = clampInt(url.searchParams.get('page'), 1, 10_000, 1);
    const limit = clampInt(url.searchParams.get('limit'), 1, 100, 20);
    const upcoming = url.searchParams.get('upcoming') === 'true' || url.searchParams.get('upcoming') === '1';
    const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
    const category = String(url.searchParams.get('category') || '').trim().slice(0, 60);
    const nowIso = new Date().toISOString();

    let q = getServerSupabase()
      .from('events')
      .select('id, title, title_en, category, date, end_date, time, location, location_en, image_url, description, description_en, capacity', { count: 'exact' })
      .is('deleted_at', null)
      .not('published_at', 'is', null)
      .lte('published_at', nowIso)
      .is('archived_at', null)
      .not('is_member_only', 'is', true);
    if (upcoming) q = q.or(`date.gte.${nowIso},end_date.gte.${nowIso}`);
    if (category) q = q.eq('category', category);
    q = q.order('date', { ascending: upcoming, nullsFirst: false }).range((page - 1) * limit, page * limit - 1);

    const res = await q;
    if (res.error) throw res.error;
    const total = res.count ?? 0;
    const data = ((res.data || []) as Row[]).map((e) => ({
      id: e.id,
      title: (lang === 'en' && e.title_en) || e.title,
      category: e.category,
      start: e.date,
      end: e.end_date,
      time: e.time,
      location: (lang === 'en' && e.location_en) || e.location,
      summary: stripHtmlToText(String((lang === 'en' && e.description_en) || e.description || '')).slice(0, 500),
      image_url: e.image_url && /^https?:\/\//.test(e.image_url) ? e.image_url : null,
      url: `${SITE}/${lang}/akce/${e.id}`,
      ical_url: `${SITE}/api/ical/events/${e.id}?lang=${lang}`,
    }));
    const pages = Math.max(1, Math.ceil(total / limit));
    const next = page < pages ? `${SITE}/api/public/v1/events?${new URLSearchParams({ ...Object.fromEntries(url.searchParams), page: String(page + 1), limit: String(limit) })}` : null;
    return NextResponse.json(
      { data, meta: { page, limit, total, pages, next, generated_at: nowIso, version: 'v1' } },
      { headers: { ...CORS, 'Cache-Control': CACHE } },
    );
  } catch {
    return NextResponse.json({ error: 'INTERNAL_ERROR' }, { status: 500, headers: { ...CORS, 'Cache-Control': 'no-store' } });
  }
}
