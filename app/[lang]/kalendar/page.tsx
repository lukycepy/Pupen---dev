import type { Metadata } from 'next';
import { staffLayers } from '@/lib/calendar-layers';
import { CalendarDays } from 'lucide-react';
import PageIntro, { PageShell } from '@/app/components/content/PageIntro';
import { addDays, CALENDAR_VIEWS, filtersFromParams, isValidDay, todayPrague, type CalendarView as View } from '@/lib/calendar';
import { readCalendarItems } from '@/lib/calendar-server';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import CalendarView from './CalendarView';

export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).calendarPage;
  return {
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: { canonical: `/${lang}/kalendar`, types: { 'text/calendar': `/api/calendar/ics?lang=${lang}` } },
  };
}

function one(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * Veřejný / členský kalendář (CAL-001). Viditelnost modulu hlídá ensureModuleVisible, jednotlivé položky RLS
 * (audience public / members; interní jen správci). Načítá se okno kolem zobrazeného data; posun mimo okno
 * znovu načte stránku s novým `datum`. Filtry a pohled jsou v URL, odkaz jde sdílet (CAL-030).
 */
export default async function CalendarPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<SearchParams> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('calendar', lang, `/${lang}/kalendar`);
  const sp = await searchParams;
  const dict = await getDictionary(lang);
  const t = dict.calendarPage;
  const today = todayPrague();
  const requestedDay = one(sp.datum);
  const anchor = requestedDay && isValidDay(requestedDay) ? requestedDay : today;
  const requestedView = one(sp.pohled);
  const view: View = CALENDAR_VIEWS.includes(requestedView as View) ? (requestedView as View) : 'month';
  const from = addDays(anchor < today ? anchor : today, -200);
  const to = addDays(anchor > today ? anchor : today, 400);
  const items = [...(await readCalendarItems({ from, to, lang })), ...(await staffLayers(from, to, lang))].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  const filters = filtersFromParams((key) => one(sp[key]));

  return (
    <PageShell>
      <PageIntro compact icon={CalendarDays} badge={t.badge} title={t.title} subtitle={t.subtitle} />
      <CalendarView items={items} today={today} range={{ from, to }} initialView={view} initialAnchor={anchor} initialFilters={filters} />
    </PageShell>
  );
}
