'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { CalendarPlus, Copy, Printer, Share2 } from 'lucide-react';
import CalendarBoard from '@/app/components/calendar/CalendarBoard';
import CalendarFilterBar from '@/app/components/calendar/CalendarFilterBar';
import CalendarItemDetail from '@/app/components/calendar/CalendarItemDetail';
import { secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { applyFilters, filtersToParams, type CalendarFilters, type CalendarItem, type CalendarView as View } from '@/lib/calendar';

const noopSubscribe = () => () => undefined;

export default function CalendarView({
  items,
  today,
  range,
  initialView,
  initialAnchor,
  initialFilters,
}: {
  items: CalendarItem[];
  today: string;
  range: { from: string; to: string };
  initialView: View;
  initialAnchor: string;
  initialFilters: CalendarFilters;
}) {
  const lang = useLang();
  const dict = useDictionary();
  const t = dict.calendarPage;
  const router = useRouter();
  const { showToast } = useToast();
  const [view, setView] = React.useState<View>(initialView);
  const [anchor, setAnchor] = React.useState(initialAnchor);
  const [filters, setFilters] = React.useState<CalendarFilters>(initialFilters);
  const [open, setOpen] = React.useState<CalendarItem | null>(null);

  const query = React.useCallback(
    (overrides: Record<string, string | null> = {}) =>
      filtersToParams(filters, { pohled: view === 'month' ? null : view, datum: anchor === today ? null : anchor, ...overrides }).toString(),
    [filters, view, anchor, today],
  );

  // Sdílitelná URL s filtry (CAL-030) bez nové navigace.
  React.useEffect(() => {
    const qs = query();
    const url = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', url);
  }, [query]);

  const changeAnchor = (day: string) => {
    setAnchor(day);
    // Mimo načtené okno: server načte nové okno kolem data.
    if (day < range.from || day > range.to) router.push(`/${lang}/kalendar?${filtersToParams(filters, { pohled: view === 'month' ? null : view, datum: day }).toString()}`);
  };

  const visible = React.useMemo(() => applyFilters(items, { ...filters, archive: true }, today), [items, filters, today]);
  const agenda = React.useMemo(() => applyFilters(items, filters, today), [items, filters, today]);
  const tags = React.useMemo(() => [...new Set(items.flatMap((i) => i.tags))].sort(), [items]);

  const feedQuery = filtersToParams({ ...filters, archive: false }, { lang }).toString();
  const origin = React.useSyncExternalStore(noopSubscribe, () => window.location.origin, () => '');
  const icsUrl = `${origin}/api/calendar/ics?${feedQuery}`;
  const webcalUrl = icsUrl.replace(/^https?:\/\//, 'webcal://');
  const printHref = `/${lang}/kalendar/tisk?${filtersToParams(filters, { m: anchor.slice(0, 7) }).toString()}`;

  const copy = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(message, 'success');
    } catch {
      window.prompt('', text);
    }
  };

  return (
    <div className="space-y-6">
      <CalendarFilterBar filters={filters} onChange={setFilters} availableTags={tags} />
      <section className="rounded-[2rem] border-2 border-black bg-white p-4 sm:p-6 dark:border-white dark:bg-black">
        <CalendarBoard
          items={visible}
          agendaItems={agenda}
          view={view}
          onViewChange={setView}
          anchor={anchor}
          onAnchorChange={changeAnchor}
          today={today}
          onOpen={setOpen}
          toolbarExtra={
            <>
              <button type="button" className={smallButtonClass} onClick={() => void copy(window.location.href, t.shareCopied)}>
                <Share2 size={14} aria-hidden="true" />
                {t.share}
              </button>
              <a href={printHref} className={smallButtonClass}>
                <Printer size={14} aria-hidden="true" />
                {t.print}
              </a>
            </>
          }
        />
        {!visible.length && view !== 'agenda' ? <p className="mt-4 text-center text-sm font-bold text-stone-500 dark:text-stone-400">{dict.calendar.emptyFiltered}</p> : null}
      </section>
      <section className="space-y-3 rounded-[2rem] border-2 border-black bg-white p-5 sm:p-6 dark:border-white dark:bg-black" aria-labelledby="calendar-subscribe">
        <h2 id="calendar-subscribe" className="flex items-center gap-2 text-lg font-extrabold text-black dark:text-white">
          <CalendarPlus size={18} className="text-green-600 dark:text-green-400" aria-hidden="true" />
          {t.subscribeTitle}
        </h2>
        <p className="text-sm font-medium text-stone-600 dark:text-stone-300">{t.subscribeText}</p>
        <div className="flex flex-wrap gap-2">
          <a href={webcalUrl} className={secondaryButtonClass}>
            <CalendarPlus size={14} aria-hidden="true" />
            {t.subscribeWebcal}
          </a>
          <button type="button" className={secondaryButtonClass} onClick={() => void copy(icsUrl, t.copied)}>
            <Copy size={14} aria-hidden="true" />
            {t.copyIcs}
          </button>
        </div>
      </section>
      <CalendarItemDetail item={open} onClose={() => setOpen(null)} />
    </div>
  );
}
