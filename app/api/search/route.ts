import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/client-ip';
import { pick } from '@/lib/content';
import { listArticles, listDocuments, listEvents, listFaq } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { SEARCH_MIN_LENGTH, matchCandidates, type SearchCandidate } from '@/lib/site-search';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Globální vyhledávání (WEB-003): aktuality, akce, dokumenty a FAQ. Čte přes RLS (skrytý modul nebo obsah, který
 * návštěvník nesmí vidět, se nenajde), chyba DB = prázdný výsledek. Limit 60 dotazů/min na IP.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
  const headers = { 'Cache-Control': 'no-store' };
  if (!rateLimit(`search:${getClientIp(req.headers) ?? 'unknown'}`, 60, 60_000).ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers });
  if (q.length < SEARCH_MIN_LENGTH) return NextResponse.json({ hits: [] }, { headers });

  const [articles, events, documents, faq] = await Promise.all([listArticles({ limit: 100 }), listEvents({ scope: 'all', limit: 100 }), listDocuments(), listFaq()]);
  const p = (row: unknown, key: string) => pick(row as Record<string, unknown>, key, lang) ?? '';
  const candidates: SearchCandidate[] = [
    ...articles.map((a) => ({ kind: 'news' as const, title: p(a, 'title'), text: `${p(a, 'excerpt')} ${a.tags.join(' ')}`, href: `/${lang}/aktuality/${a.slug}` })),
    ...events.map((e) => ({ kind: 'events' as const, title: p(e, 'title'), text: `${p(e, 'description')} ${e.location_name ?? ''}`, href: `/${lang}/akce/${e.slug}` })),
    ...documents.map((d) => ({ kind: 'documents' as const, title: p(d, 'title'), text: p(d, 'description'), href: d.file_url ?? `/${lang}/dokumenty`, external: !!d.file_url })),
    ...faq.map((f) => ({ kind: 'faq' as const, title: p(f, 'question'), text: p(f, 'answer'), href: `/${lang}/faq` })),
  ];
  return NextResponse.json({ hits: matchCandidates(candidates, q) }, { headers });
}
