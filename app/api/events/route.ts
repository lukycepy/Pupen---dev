import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { withSchemaCacheRetry } from '@/lib/schema-cache-retry';
import { getPublicBaseUrl } from '@/lib/public-base-url';

export const runtime = 'nodejs';
export const revalidate = 60;

/**
 * GET /api/events?lang=cs&scope=upcoming|past|all&limit=50
 * Veřejný seznam publikovaných (nearchivovaných) akcí – jen veřejná pole, bez interních dat.
 */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
    const scope = ['upcoming', 'past', 'all'].includes(String(url.searchParams.get('scope'))) ? String(url.searchParams.get('scope')) : 'upcoming';
    const limitRaw = Number(url.searchParams.get('limit') || 50);
    const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.floor(limitRaw))) : 50;
    const nowIso = new Date().toISOString();
    const supabase = getServerSupabase();

    const res = await withSchemaCacheRetry(supabase, () => {
      let query = supabase
        .from('events')
        .select('id, title, title_en, category, date, end_date, location, location_en, image_url, capacity, is_member_only, ticket_sale_end')
        .is('deleted_at', null)
        .not('published_at', 'is', null)
        .lte('published_at', nowIso)
        .is('archived_at', null);
      if (scope === 'upcoming') query = query.gte('date', new Date(Date.now() - 12 * 3600_000).toISOString());
      if (scope === 'past') query = query.lt('date', nowIso);
      return query.order('date', { ascending: scope !== 'past' }).limit(limit);
    });
    if (res.error) throw res.error;

    const base = getPublicBaseUrl();
    const events = (res.data || []).map((e: Record<string, any>) => ({
      id: e.id,
      title: (lang === 'en' && e.title_en) || e.title,
      category: e.category || null,
      date: e.date,
      endDate: e.end_date || null,
      location: (lang === 'en' && e.location_en) || e.location || null,
      imageUrl: e.image_url || null,
      capacity: e.capacity ?? null,
      memberOnly: e.is_member_only === true,
      ticketSaleEnd: e.ticket_sale_end || null,
      url: `${base}/${lang}/akce/${e.id}`,
      ics: `${base}/api/ical/events/${e.id}?lang=${lang}`,
    }));

    return NextResponse.json({ ok: true, lang, scope, count: events.length, events }, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=120, stale-while-revalidate=600' } });
  } catch (error) {
    console.error('[api/events]', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: 'EVENTS_UNAVAILABLE' }, { status: 500 });
  }
}
