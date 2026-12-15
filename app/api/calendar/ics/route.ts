import { CALENDAR_MODULE } from '@/lib/calendar';
import { buildCalendarIcs, readCalendarItems } from '@/lib/calendar-server';
import { getDictionary } from '@/lib/get-dictionary';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getModuleAccess, getReaderSupabase } from '@/lib/public-content';
import { filterFeed, parseFeedQuery } from '../query';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Odběr kalendáře (.ics / webcal://) do Google, Apple i Outlooku (CAL-010). Filtry v URL (CAL-011):
 * ?kat=event,deadline&pusobnost=fappz&mistnost=A341&lang=en. Kalendářové aplikace neposílají cookie,
 * proto feed obsahuje jen veřejné položky a jen u veřejného modulu.
 */
export async function GET(req: Request) {
  const supabase = await getReaderSupabase({ withSession: false });
  if ((await getModuleAccess(CALENDAR_MODULE, supabase)) !== 'ok') {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const query = parseFeedQuery(new URL(req.url));
  const items = filterFeed(await readCalendarItems({ from: query.from, to: query.to, lang: query.lang, client: supabase }), query);
  const dict = await getDictionary(query.lang);
  const body = buildCalendarIcs(items, query.lang, getPublicBaseUrl(), dict.calendarPage.feedName);
  return new Response(body, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="pupen-kalendar.ics"',
      'Cache-Control': 'public, max-age=900, s-maxage=900',
    },
  });
}
