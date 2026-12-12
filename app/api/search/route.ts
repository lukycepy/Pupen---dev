import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { guardPublicGet } from '@/lib/public-post-guard';
import { getBearerToken, getEffectiveProfileByToken } from '@/lib/server-auth';
import { globalSearch, type SearchScope } from '@/lib/search/global';
import type {
  SearchArchiveResult,
  SearchDiscountResult,
  SearchEventResult,
  SearchFaqResult,
  SearchGuideResult,
  SearchPageResult,
  SearchPostResult,
  SearchResults,
} from '@/types/search';

function getAnonServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Missing Supabase env');
  return createClient(url, key);
}

type SearchRow =
  | SearchEventResult
  | SearchPostResult
  | SearchFaqResult
  | SearchDiscountResult
  | SearchGuideResult
  | SearchArchiveResult;

type QueryResult<T> = {
  data?: T[] | null;
  error?: { message?: string } | null;
};

const EMPTY_RESULTS: SearchResults = {
  pages: [],
  events: [],
  posts: [],
  faqs: [],
  books: [],
  discounts: [],
  guide: [],
  archive: [],
};

export async function GET(req: Request) {
  try {
    const g = await guardPublicGet(req, { keyPrefix: 'search', windowMs: 60_000, max: 120, tooManyMessage: 'Too many requests' });
    if (!g.ok) return g.response;

    const url = new URL(req.url);
    const scopeParam = url.searchParams.get('scope');
    if (scopeParam) return unifiedSearch(req, url, scopeParam);
    const qRaw = (url.searchParams.get('q') || '').trim();
    const q = qRaw.slice(0, 80);
    const lang = (url.searchParams.get('lang') || 'cs') === 'en' ? 'en' : 'cs';
    const limit = Math.max(1, Math.min(10, Number(url.searchParams.get('limit') || 5)));

    const norm = (s: unknown) =>
      String(s || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '');

    const pagesAll: Array<{ id: string; href: string; titleCs: string; titleEn: string }> = [
      { id: 'prihlaska', href: '/prihlaska', titleCs: 'Přihláška', titleEn: 'Application' },
      { id: 'login', href: '/login', titleCs: 'Přihlášení členů', titleEn: 'Member login' },
      { id: 'akce', href: '/akce', titleCs: 'Akce', titleEn: 'Events' },
      { id: 'novinky', href: '/novinky', titleCs: 'Novinky', titleEn: 'News' },
      { id: 'kontakt', href: '/kontakt', titleCs: 'Kontakt', titleEn: 'Contact' },
      { id: 'o-nas', href: '/o-nas', titleCs: 'O nás', titleEn: 'About' },
      { id: 'sos', href: '/sos', titleCs: 'SOS pro prváky', titleEn: 'Freshman SOS' },
      { id: 'schranka-duvery', href: '/schranka-duvery', titleCs: 'Schránka důvěry', titleEn: 'Trust box' },
      { id: 'pruvodce', href: '/pruvodce', titleCs: 'Průvodce', titleEn: 'Guide' },
      { id: 'slevy', href: '/slevy', titleCs: 'Slevy', titleEn: 'Discounts' },
      { id: 'archiv', href: '/archiv', titleCs: 'Archiv aktivit', titleEn: 'Archive' },
      { id: 'galerie', href: '/galerie', titleCs: 'Fotogalerie', titleEn: 'Gallery' },
      { id: 'daruj', href: '/daruj', titleCs: 'Daruj', titleEn: 'Donate' },
      { id: 'podpora', href: '/support', titleCs: 'Podpora', titleEn: 'Support' },
    ];

    const pages: SearchPageResult[] = pagesAll
      .map((p) => ({
        id: p.id,
        href: `/${lang}${p.href}`,
        title: lang === 'en' ? p.titleEn : p.titleCs,
      }))
      .filter((p) => {
        const nq = norm(q);
        return nq.length >= 2 && (norm(p.title).includes(nq) || norm(p.href).includes(nq));
      })
      .slice(0, limit);

    if (q.length < 2) {
      return NextResponse.json({
        ok: true,
        results: EMPTY_RESULTS,
      });
    }

    const nowIso = new Date().toISOString();
    const supabase = getAnonServerSupabase();

    const safe = async <T extends SearchRow>(p: unknown): Promise<QueryResult<T>> => {
      try {
        const res = (await p) as QueryResult<T>;
        if (res?.error) {
          const msg = String(res.error.message || '');
          if (/does not exist|schema cache|Could not find the table|Could not find the function|column .* does not exist/i.test(msg)) {
            return { data: [] as T[] };
          }
          return { data: [] as T[] };
        }
        return res;
      } catch {
        return { data: [] as T[] };
      }
    };

    const archivePrimary = async () =>
      safe(
        supabase
          .from('activity_archive')
          .select('id,year,title,title_en,description,description_en')
          .or(
            `title.ilike.%${q}%,title_en.ilike.%${q}%,description.ilike.%${q}%,description_en.ilike.%${q}%`,
          )
          .order('year', { ascending: false })
          .limit(limit),
      );

    const archiveFallback = async () =>
      safe(
        supabase
          .from('archive_entries')
          .select('id,year,title,title_en,description,description_en')
          .or(
            `title.ilike.%${q}%,title_en.ilike.%${q}%,description.ilike.%${q}%,description_en.ilike.%${q}%`,
          )
          .order('year', { ascending: false })
          .limit(limit),
      );

    const [eventsRes, postsRes, faqsRes, discountsRes, guideRes, archiveResPrimary] = await Promise.all([
      (async () => {
        const run = (withMemberFilter: boolean) => {
          let q1 = supabase
            .from('events')
            .select('id,title,title_en,date,location,image_url,published_at')
            .not('published_at', 'is', null)
            .lte('published_at', nowIso)
            .or(`title.ilike.%${q}%,title_en.ilike.%${q}%`)
            .order('date', { ascending: true })
            .limit(limit);
          if (withMemberFilter) q1 = q1.eq('is_member_only', false);
          return q1;
        };
        let res = await run(true);
        if (res?.error && /is_member_only/i.test(res.error.message) && /schema cache/i.test(res.error.message)) {
          res = await run(false);
        }
        return res;
      })(),
      supabase
        .from('posts')
        .select('id,title,title_en,excerpt,excerpt_en,category,image_url,published_at')
        .not('published_at', 'is', null)
        .lte('published_at', nowIso)
        .or(`title.ilike.%${q}%,title_en.ilike.%${q}%,excerpt.ilike.%${q}%,excerpt_en.ilike.%${q}%`)
        .order('published_at', { ascending: false })
        .limit(limit),
      supabase
        .from('faqs')
        .select('id,question,question_en,answer,answer_en,category,sort_order,is_public')
        .eq('is_public', true)
        .or(`question.ilike.%${q}%,question_en.ilike.%${q}%,answer.ilike.%${q}%,answer_en.ilike.%${q}%`)
        .order('sort_order', { ascending: true })
        .limit(limit),
      safe(
        supabase
          .from('isic_discounts')
          .select('id,title,category,discount,location_name')
          .or(`title.ilike.%${q}%,category.ilike.%${q}%`)
          .order('title', { ascending: true })
          .limit(limit),
      ),
      safe(
        supabase
          .from('freshman_guide')
          .select('id,slug,title,category,excerpt,content,sort_order')
          .or(`title.ilike.%${q}%,content.ilike.%${q}%,excerpt.ilike.%${q}%`)
          .order('sort_order', { ascending: true })
          .limit(limit),
      ),
      archivePrimary(),
    ]);

    const eventsOk = eventsRes?.error ? { data: [] } : eventsRes;
    const postsOk = postsRes?.error ? { data: [] } : postsRes;
    const faqsOk = faqsRes?.error ? { data: [] } : faqsRes;

    const archiveRes =
      (archiveResPrimary?.data || []).length > 0 ? archiveResPrimary : await archiveFallback();

    const normalize = <T extends SearchRow>(row: T): T => {
      if (!row || typeof row !== 'object') return row;
      if (lang !== 'en') return row;
      const copy = { ...row } as T & Record<string, unknown>;
      if (copy.title_en) copy.title = copy.title_en;
      if (copy.excerpt_en) copy.excerpt = copy.excerpt_en;
      if (copy.question_en) copy.question = copy.question_en;
      if (copy.answer_en) copy.answer = copy.answer_en;
      if (copy.description_en) copy.description = copy.description_en;
      return copy as T;
    };

    return NextResponse.json({
      ok: true,
      results: {
        pages,
        events: (eventsOk.data || []).map(normalize),
        posts: (postsOk.data || []).map(normalize),
        faqs: (faqsOk.data || []).map(normalize),
        books: [],
        discounts: (discountsRes.data || []).map(normalize),
        guide: (guideRes.data || []).map(normalize),
        archive: (archiveRes.data || []).map(normalize),
      },
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * Sjednocené vyhledávání (Command Palette): ?q=&scope=public|member|admin&lang=.
 * Rozsah se vždy sníží na to, co volajícímu dovolí jeho token (bez tokenu = veřejný).
 */
async function unifiedSearch(req: Request, url: URL, scopeParam: string) {
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
  const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
  const limit = Math.max(1, Math.min(40, Number(url.searchParams.get('limit') || 24)));
  const requested: SearchScope = scopeParam === 'admin' ? 'admin' : scopeParam === 'member' ? 'member' : 'public';

  let scope: SearchScope = 'public';
  let profile: Record<string, unknown> | null = null;
  const token = getBearerToken(req);
  if (token && requested !== 'public') {
    try {
      const res = await getEffectiveProfileByToken(token);
      profile = (res?.profile || null) as Record<string, unknown> | null;
      const isAdmin = profile?.has_admin_access === true;
      const isMember = profile?.has_member_access === true || isAdmin;
      if (requested === 'admin' && isAdmin) scope = 'admin';
      else if (isMember) scope = 'member';
    } catch {
      scope = 'public';
    }
  }

  const items = await globalSearch(q, lang, { scope, profile }, limit);
  return NextResponse.json(
    { ok: true, scope, isAdmin: profile?.has_admin_access === true, items },
    { headers: { 'Cache-Control': scope === 'public' && requested === 'public' ? 'public, max-age=30, s-maxage=60, stale-while-revalidate=300' : 'private, no-store' } },
  );
}
