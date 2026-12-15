import { addDays, applyFilters, filtersFromParams, isValidDay, todayPrague, type CalendarItem } from '@/lib/calendar';
import { defaultFeedRange } from '@/lib/calendar-server';

/** Společné parametry JSON API a .ics feedu: ?from=YYYY-MM-DD&to=YYYY-MM-DD&lang=cs|en + filtry (kat, pusobnost, mistnost, stitek, q). */
export function parseFeedQuery(url: URL) {
  const today = todayPrague();
  const fallback = defaultFeedRange(today);
  let from = url.searchParams.get('from') ?? fallback.from;
  let to = url.searchParams.get('to') ?? fallback.to;
  if (!isValidDay(from)) from = fallback.from;
  if (!isValidDay(to) || to < from) to = fallback.to;
  // Nejvýš ~2 roky najednou, aby dotaz zůstal levný.
  if (to > addDays(from, 750)) to = addDays(from, 750);
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
  // Feed vrací i proběhlé položky v okně (archiv zapnutý), filtr archivu se týká jen UI.
  const filters = { ...filtersFromParams((k) => url.searchParams.get(k)), archive: true };
  return { from, to, lang, filters, today } as const;
}

export function filterFeed(items: CalendarItem[], query: ReturnType<typeof parseFeedQuery>) {
  return applyFilters(items, query.filters, query.today);
}
