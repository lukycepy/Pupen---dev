import { NextResponse } from 'next/server';
import { CALENDAR_MODULE, itemTitle } from '@/lib/calendar';
import { readCalendarItems } from '@/lib/calendar-server';
import { getModuleAccess, getReaderSupabase } from '@/lib/public-content';
import { filterFeed, parseFeedQuery } from './query';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Veřejné JSON API kalendáře (CAL-044), např. pro studentské mobilní aplikace. Bez session: vrací jen položky
 * s audience 'public' a veřejné akce, a jen když je modul calendar veřejný. Jinak 404.
 */
export async function GET(req: Request) {
  const supabase = await getReaderSupabase({ withSession: false });
  if ((await getModuleAccess(CALENDAR_MODULE, supabase)) !== 'ok') {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const query = parseFeedQuery(new URL(req.url));
  const items = filterFeed(await readCalendarItems({ from: query.from, to: query.to, lang: query.lang, client: supabase }), query);
  const body = {
    from: query.from,
    to: query.to,
    timezone: 'Europe/Prague',
    items: items.map((i) => ({
      id: i.key,
      source: i.source,
      title: itemTitle(i, query.lang),
      category: i.category,
      scope: i.scope,
      all_day: i.all_day,
      start_date: i.startDay,
      end_date: i.endDay,
      start_time: i.startTime,
      end_time: i.endTime,
      location: i.location,
      room: i.room_key,
      tentative: i.is_tentative,
      tags: i.tags,
      url: i.url,
    })),
  };
  return NextResponse.json(body, {
    headers: { 'Cache-Control': 'public, max-age=300, s-maxage=300', 'Access-Control-Allow-Origin': '*' },
  });
}
