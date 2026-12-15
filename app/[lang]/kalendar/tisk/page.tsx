import type { Metadata } from 'next';
import Link from 'next/link';
import { applyFilters, filtersFromParams, formatDay, isValidMonth, itemCoversDay, itemTitle, monthGrid, todayPrague } from '@/lib/calendar';
import { readCalendarItems } from '@/lib/calendar-server';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import PrintButton from './PrintButton';

export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { title: (await getDictionary(lang)).calendarPage.printMetaTitle, robots: { index: false, follow: false } };
}

/**
 * Tisknutelný plakát měsíce (CAL-021): A4 na šířku, černobíle. PDF vznikne v prohlížeči přes Tisk → Uložit jako PDF,
 * bez serverového generátoru. Respektuje stejné filtry jako kalendář (?m=YYYY-MM&kat=…).
 */
export default async function CalendarPrintPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<SearchParams> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('calendar', lang, `/${lang}/kalendar`);
  const sp = await searchParams;
  const dict = await getDictionary(lang);
  const t = dict.calendarPage;
  const today = todayPrague();
  const m = typeof sp.m === 'string' && isValidMonth(sp.m) ? sp.m : today.slice(0, 7);
  const days = monthGrid(m);
  const filters = { ...filtersFromParams((key) => (typeof sp[key] === 'string' ? (sp[key] as string) : null)), archive: true };
  const items = applyFilters(await readCalendarItems({ from: days[0], to: days[days.length - 1], lang }), filters, today);
  const weekdays = Array.from({ length: 7 }, (_, i) => formatDay(`2024-01-0${i + 1}`, lang, { weekday: 'short' }));
  const back = `/${lang}/kalendar?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => k !== 'm' && typeof v === 'string') as [string, string][]).toString()}`;

  return (
    <div className="mx-auto max-w-6xl space-y-4 bg-white px-4 py-8 text-black print:max-w-none print:p-0 dark:bg-black dark:text-white print:dark:bg-white print:dark:text-black">
      <style>{'@page { size: A4 landscape; margin: 10mm; }'}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={back} className="font-bold text-green-700 underline-offset-4 hover:underline dark:text-green-400">
          ← {t.back}
        </Link>
        <div className="flex items-center gap-3">
          <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{t.printHint}</p>
          <PrintButton label={t.printButton} />
        </div>
      </div>
      <h1 className="text-3xl font-extrabold capitalize tracking-tight">
        {formatDay(`${m}-01`, lang, { month: 'long', year: 'numeric' })} · {t.feedName}
      </h1>
      <table className="w-full table-fixed border-collapse border-2 border-black text-[11px] dark:border-white print:dark:border-black">
        <thead>
          <tr>
            {weekdays.map((w) => (
              <th key={w} scope="col" className="border-2 border-black px-1 py-1 text-center font-black uppercase dark:border-white print:dark:border-black">
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: days.length / 7 }, (_, row) => (
            <tr key={row}>
              {days.slice(row * 7, row * 7 + 7).map((day) => (
                <td key={day} className={`h-24 border border-black align-top dark:border-white print:dark:border-black ${day.startsWith(m) ? '' : 'text-stone-400'}`}>
                  <p className="px-1 font-black">{Number(day.slice(8))}</p>
                  <ul className="space-y-0.5 px-1 pb-1">
                    {items
                      .filter((i) => itemCoversDay(i, day))
                      .map((i) => (
                        <li key={i.key} className={`leading-tight ${i.is_background ? 'italic text-stone-600 dark:text-stone-300 print:dark:text-stone-600' : 'font-bold'}`}>
                          {i.startTime && i.startDay === day ? `${i.startTime} ` : ''}
                          {i.is_tentative ? '? ' : ''}
                          {itemTitle(i, lang)}
                        </li>
                      ))}
                  </ul>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
