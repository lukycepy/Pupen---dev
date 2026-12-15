import type { SupabaseClient } from '@supabase/supabase-js';
import { getModuleAccess, getReaderSupabase } from '@/lib/public-content';
import { escapeText, foldLine, stamp } from '@/lib/ics';
import {
  addDays,
  CALENDAR_ENTRY_COLUMNS,
  entryToItem,
  eventToItem,
  itemDescription,
  itemTitle,
  normalizeEntry,
  pragueToIso,
  sortItems,
  type CalendarItem,
} from '@/lib/calendar';

/**
 * Čtení kalendáře pro veřejnou stránku, JSON API a .ics feed. Anon klíč (+ JWT z cookie, pokud se má číst se session),
 * takže viditelnost hlídá RLS: modul calendar (module_readable) a audience položek. Akce z modulu Akce se přidají
 * jako vrstva, jen když je modul events pro návštěvníka čitelný. Chyby DB = prázdný výsledek (build nesmí padat).
 */

const TIMEOUT_MS = 4000;
const EVENT_LAYER_COLUMNS = 'id, slug, title_cs, title_en, description_cs, description_en, location_name, starts_at, ends_at, visibility, status';

function logError(context: string, error: unknown) {
  console.error(`[calendar] ${context}:`, error instanceof Error ? error.message : (error as { message?: string })?.message ?? error);
}

/** Položky (a akce) překrývající rozsah dní [from, to] včetně. */
export async function readCalendarItems(options: {
  from: string;
  to: string;
  lang: string;
  withSession?: boolean;
  client?: SupabaseClient | null;
  includeEvents?: boolean;
}): Promise<CalendarItem[]> {
  const supabase = options.client === undefined ? await getReaderSupabase({ withSession: options.withSession !== false }) : options.client;
  if (!supabase) return [];
  const fromIso = pragueToIso(options.from, '00:00');
  const toIso = pragueToIso(addDays(options.to, 1), '00:00');
  const items: CalendarItem[] = [];

  try {
    const { data, error } = await supabase
      .from('calendar_entries')
      .select(CALENDAR_ENTRY_COLUMNS)
      .or(
        `and(all_day.eq.false,starts_at.lt."${toIso}",or(starts_at.gte."${fromIso}",ends_at.gte."${fromIso}")),and(all_day.eq.true,start_date.lte.${options.to},end_date.gte.${options.from})`,
      )
      .limit(2000)
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error) throw error;
    for (const row of data ?? []) {
      const item = entryToItem(normalizeEntry(row as Record<string, unknown>));
      if (item) items.push(item);
    }
  } catch (error) {
    logError('calendar_entries', error);
  }

  if (options.includeEvents !== false && (await getModuleAccess('events', supabase)) === 'ok') {
    try {
      const { data, error } = await supabase
        .from('events')
        .select(EVENT_LAYER_COLUMNS)
        .is('deleted_at', null)
        .neq('status', 'draft')
        .neq('status', 'cancelled')
        .neq('visibility', 'private_link')
        .lt('starts_at', toIso)
        .or(`starts_at.gte."${fromIso}",ends_at.gte."${fromIso}"`)
        .limit(500)
        .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
      if (error) throw error;
      for (const row of data ?? []) {
        const r = row as Record<string, unknown>;
        items.push(
          eventToItem(
            {
              id: String(r.id),
              slug: String(r.slug),
              title_cs: String(r.title_cs ?? ''),
              title_en: String(r.title_en ?? ''),
              description_cs: String(r.description_cs ?? ''),
              description_en: String(r.description_en ?? ''),
              location_name: typeof r.location_name === 'string' ? r.location_name : null,
              starts_at: String(r.starts_at),
              ends_at: typeof r.ends_at === 'string' ? r.ends_at : null,
              visibility: String(r.visibility ?? 'public'),
            },
            options.lang,
          ),
        );
      }
    } catch (error) {
      logError('events layer', error);
    }
  }
  return sortItems(items);
}

/** .ics celého (vyfiltrovaného) kalendáře pro odběr přes WebCal (CAL-010, CAL-011). */
export function buildCalendarIcs(items: CalendarItem[], lang: string, baseUrl: string, name: string): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Studentsky spolek Pupen//pupen.org kalendar//CS',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    'X-WR-TIMEZONE:Europe/Prague',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
  ];
  const now = stamp(new Date());
  for (const item of items) {
    const title = `${item.is_tentative ? '(?) ' : ''}${itemTitle(item, lang)}`;
    const url = item.url ? (item.url.startsWith('/') ? `${baseUrl}${item.url}` : item.url) : '';
    const description = [itemDescription(item, lang).slice(0, 2000), url].filter(Boolean).join('\n\n');
    lines.push('BEGIN:VEVENT', `UID:${item.source}-${item.id}@pupen.org`, `DTSTAMP:${now}`);
    if (item.all_day || !item.startTime) {
      lines.push(`DTSTART;VALUE=DATE:${item.startDay.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(item.endDay, 1).replace(/-/g, '')}`);
    } else {
      const start = pragueToIso(item.startDay, item.startTime);
      const end = item.endTime ? pragueToIso(item.endDay, item.endTime) : new Date(Date.parse(start) + 60 * 60 * 1000).toISOString();
      lines.push(`DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`);
    }
    lines.push(`SUMMARY:${escapeText(title)}`);
    if (item.location) lines.push(`LOCATION:${escapeText(item.location)}`);
    if (description) lines.push(`DESCRIPTION:${escapeText(description)}`);
    if (url) lines.push(`URL:${url}`);
    lines.push(`CATEGORIES:${escapeText(item.category)}`);
    lines.push(item.is_tentative ? 'STATUS:TENTATIVE' : 'STATUS:CONFIRMED', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** Výchozí okno feedu a API: 60 dní zpět, 400 dní dopředu. */
export function defaultFeedRange(today: string): { from: string; to: string } {
  return { from: addDays(today, -60), to: addDays(today, 400) };
}
