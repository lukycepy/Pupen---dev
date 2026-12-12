import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { buildCalendarIcs, escapeIcsText, foldIcsLine, formatIcsDateUtc, stripHtmlToText } from '@/lib/calendar/ics';
import { getPublicBaseUrl, getPublicHost } from '@/lib/public-base-url';

function addHours(date: Date, hours: number) {
  const d = new Date(date);
  d.setHours(d.getHours() + hours);
  return d;
}

/**
 * Sdílený generátor veřejného iCal feedu akcí.
 * sinceDays: jen akce, které začínají nejdřív před N dny (feed pro odběr nadcházejících akcí).
 */
export async function buildEventsIcsResponse(req: Request, opts: { sinceDays?: number } = {}) {
  const url = new URL(req.url);
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
  const nowIso = new Date().toISOString();
  const baseUrl = getPublicBaseUrl();
  const host = getPublicHost();

  const select =
    'id,title,title_en,description_html,description_html_en,description,description_en,location,location_en,date,end_date,published_at';
  const run = (withMemberFilter: boolean) => {
    let q = supabase
      .from('events')
      .select(select)
      .lte('published_at', nowIso)
      .order('date', { ascending: true })
      .limit(500);
    if (withMemberFilter) q = q.eq('is_member_only', false);
    if (opts.sinceDays !== undefined) q = q.gte('date', new Date(Date.now() - opts.sinceDays * 86_400_000).toISOString());
    return q;
  };

  let res = await run(true);
  if (res.error && /is_member_only/i.test(res.error.message) && /schema cache/i.test(res.error.message)) {
    res = await run(false);
  }

  if (res.error) {
    console.error('[ical:events]', res.error.message);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
  const events = res.data || [];

  const dtstamp = formatIcsDateUtc(new Date());
  const vevents: string[] = [];

  for (const ev of events as any[]) {
    const start = ev?.date ? new Date(String(ev.date)) : null;
    if (!start || Number.isNaN(start.getTime())) continue;
    const end = ev?.end_date ? new Date(String(ev.end_date)) : addHours(start, 2);
    const title = lang === 'en' && ev?.title_en ? ev.title_en : ev?.title || 'Event';
    const loc = lang === 'en' && ev?.location_en ? ev.location_en : ev?.location || '';
    const descHtml = lang === 'en' ? (ev?.description_html_en || ev?.description_html || ev?.description_en || ev?.description) : (ev?.description_html || ev?.description || '');
    const desc = stripHtmlToText(descHtml);
    const urlEvent = `${baseUrl}/${lang}/akce/${ev.id}`;

    const lines = [
      'BEGIN:VEVENT',
      foldIcsLine(`UID:${ev.id}@${host}`),
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${formatIcsDateUtc(start)}`,
      `DTEND:${formatIcsDateUtc(end)}`,
      foldIcsLine(`SUMMARY:${escapeIcsText(title)}`),
      desc ? foldIcsLine(`DESCRIPTION:${escapeIcsText(desc)}`) : '',
      loc ? foldIcsLine(`LOCATION:${escapeIcsText(loc)}`) : '',
      foldIcsLine(`URL:${urlEvent}`),
      'END:VEVENT',
    ].filter(Boolean);
    vevents.push(lines.join('\r\n'));
  }

  const ics = buildCalendarIcs({
    calName: lang === 'en' ? 'Pupen — Events' : 'Pupen — Akce',
    prodId: '-//Pupen//Events//EN',
    events: vevents,
  });

  return new NextResponse(ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="pupen-events-${lang}.ics"`,
      'Cache-Control': 'public, max-age=300, s-maxage=600, stale-while-revalidate=3600',
    },
  });
}

