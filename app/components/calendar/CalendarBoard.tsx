'use client';

import React from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { smallButtonClass } from '@/app/components/ui/formStyles';
import { fmt } from '@/lib/format';
import {
  addDays,
  CALENDAR_VIEWS,
  CATEGORY_COLOR_CLASSES,
  formatDay,
  itemCoversDay,
  itemTitle,
  monthGrid,
  startOfWeek,
  TEAM_COLOR_CLASSES,
  type CalendarItem,
  type CalendarView,
} from '@/lib/calendar';

/**
 * Kalendář: měsíční mřížka, týden a seznam (CAL-001). Sdílí ho veřejná stránka i administrace.
 * - Položky na pozadí (akademický rok) jsou podbarvený proužek, ne „čip“ (CAL-014).
 * - Proběhlé položky jsou zašedlé (CAL-040), předběžné mají čárkovaný rámeček a „?“ (CAL-035).
 * - Barva podle týmu, jinak podle typu (CAL-016). Kolize mají červený rámeček a ikonu (CAL-013).
 * - V administraci lze položku přetáhnout na jiný den (CAL-017): HTML5 drag & drop i klávesnice přes formulář.
 */

export type CalendarBoardProps = {
  items: CalendarItem[];
  /** Položky pro seznam (u seznamu se navíc uplatní filtr archivu). */
  agendaItems?: CalendarItem[];
  view: CalendarView;
  onViewChange: (view: CalendarView) => void;
  /** Den, podle kterého se určí zobrazený měsíc / týden (YYYY-MM-DD). */
  anchor: string;
  onAnchorChange: (day: string) => void;
  today: string;
  onOpen: (item: CalendarItem) => void;
  canDrag?: (item: CalendarItem) => boolean;
  onMove?: (item: CalendarItem, newStartDay: string) => void;
  /** Klíč položky → důvod kolize. */
  collisions?: Map<string, 'room' | 'time'>;
  toolbarExtra?: React.ReactNode;
};

const MAX_CHIPS = 3;

function chipClass(item: CalendarItem, today: string, collision: boolean) {
  const color = item.team ? TEAM_COLOR_CLASSES[item.team] : CATEGORY_COLOR_CLASSES[item.category];
  return [
    'flex w-full min-w-0 items-center gap-1 rounded-lg border-2 px-1.5 py-0.5 text-left text-[11px] font-bold leading-tight transition hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500',
    color,
    item.is_tentative ? 'border-dashed' : '',
    item.endDay < today ? 'opacity-60' : '',
    collision ? 'ring-2 ring-red-600 dark:ring-red-400' : '',
  ].join(' ');
}

function weekdayNames(lang: string): string[] {
  const fmtr = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { weekday: 'short', timeZone: 'UTC' });
  // 2024-01-01 bylo pondělí.
  return Array.from({ length: 7 }, (_, i) => fmtr.format(new Date(Date.UTC(2024, 0, 1 + i))));
}

export default function CalendarBoard(props: CalendarBoardProps) {
  const { view, onViewChange, anchor, onAnchorChange, today, toolbarExtra } = props;
  const lang = useLang();
  const t = useDictionary().calendar;
  const month = anchor.slice(0, 7);

  const shift = (dir: -1 | 1) => {
    if (view === 'month') {
      const [y, m] = month.split('-').map(Number);
      const index = y * 12 + (m - 1) + dir;
      onAnchorChange(`${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`);
    } else onAnchorChange(addDays(anchor, dir * 7));
  };

  const heading =
    view === 'month'
      ? formatDay(`${month}-01`, lang, { month: 'long', year: 'numeric' })
      : view === 'week'
        ? fmt(t.weekOf, { date: formatDay(startOfWeek(anchor), lang, { day: 'numeric', month: 'numeric', year: 'numeric' }) })
        : '';

  const pill = (on: boolean) =>
    `rounded-xl border-2 px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.1em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
      on
        ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
        : 'border-black bg-white text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400'
    }`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {view !== 'agenda' ? (
            <>
              <button type="button" className={smallButtonClass} onClick={() => shift(-1)} aria-label={t.prev}>
                <ChevronLeft size={14} aria-hidden="true" />
              </button>
              <button type="button" className={smallButtonClass} onClick={() => onAnchorChange(today)}>
                {t.today}
              </button>
              <button type="button" className={smallButtonClass} onClick={() => shift(1)} aria-label={t.next}>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
              <h2 className="ml-1 text-lg font-extrabold capitalize tracking-tight text-black dark:text-white" aria-live="polite">
                {heading}
              </h2>
            </>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbarExtra}
          <div role="group" aria-label={t.viewLabel} className="flex gap-1">
            {CALENDAR_VIEWS.map((v) => (
              <button key={v} type="button" aria-pressed={view === v} className={pill(view === v)} onClick={() => onViewChange(v)}>
                {t.views[v]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {view === 'month' ? <MonthView {...props} month={month} /> : null}
      {view === 'week' ? <WeekView {...props} /> : null}
      {view === 'agenda' ? <AgendaView {...props} /> : null}
    </div>
  );
}

function Chip({ item, today, collisions, onOpen, draggable, showTime = true }: { item: CalendarItem; today: string; collisions?: Map<string, 'room' | 'time'>; onOpen: (i: CalendarItem) => void; draggable: boolean; showTime?: boolean }) {
  const lang = useLang();
  const t = useDictionary().calendar;
  const reason = collisions?.get(item.key);
  const collision = reason !== undefined;
  const collisionLabel = reason === 'room' ? t.collisionRoom : t.collisionTime;
  const title = itemTitle(item, lang);
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', item.key);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => onOpen(item)}
      className={chipClass(item, today, collision)}
      title={`${title}${item.is_tentative ? ` (${t.tentative})` : ''}${collision ? ` – ${collisionLabel}` : ''}`}
    >
      {collision ? <AlertTriangle size={11} className="shrink-0" aria-label={collisionLabel} /> : null}
      {showTime && item.startTime ? <span className="shrink-0 tabular-nums opacity-80">{item.startTime}</span> : null}
      <span className="min-w-0 truncate">
        {item.is_tentative ? '? ' : ''}
        {title}
      </span>
    </button>
  );
}

function MonthView({ items, today, onOpen, canDrag, onMove, collisions, onViewChange, onAnchorChange, month }: CalendarBoardProps & { month: string }) {
  const lang = useLang();
  const t = useDictionary().calendar;
  const days = monthGrid(month);
  const names = weekdayNames(lang);
  const [dropDay, setDropDay] = React.useState<string | null>(null);
  const byKey = React.useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);

  return (
    <div className="overflow-hidden rounded-2xl border-2 border-black dark:border-white">
      <div className="grid grid-cols-7 border-b-2 border-black bg-stone-50 dark:border-white dark:bg-stone-950" aria-hidden="true">
        {names.map((n) => (
          <div key={n} className="px-2 py-2 text-center text-[10px] font-black uppercase tracking-[0.16em] text-stone-600 dark:text-stone-300">
            {n}
          </div>
        ))}
      </div>
      <ul className="grid grid-cols-7">
        {days.map((day) => {
          const inMonth = day.startsWith(month);
          const dayItems = items.filter((i) => itemCoversDay(i, day));
          const background = dayItems.filter((i) => i.is_background);
          const foreground = dayItems.filter((i) => !i.is_background);
          const isToday = day === today;
          return (
            <li
              key={day}
              onDragOver={
                onMove
                  ? (e) => {
                      e.preventDefault();
                      setDropDay(day);
                    }
                  : undefined
              }
              onDragLeave={onMove ? () => setDropDay((d) => (d === day ? null : d)) : undefined}
              onDrop={
                onMove
                  ? (e) => {
                      e.preventDefault();
                      setDropDay(null);
                      const item = byKey.get(e.dataTransfer.getData('text/plain'));
                      if (item && item.startDay !== day) onMove(item, day);
                    }
                  : undefined
              }
              className={`min-h-[6.5rem] min-w-0 space-y-1 border-b border-r border-black/15 p-1.5 sm:p-2 dark:border-white/20 ${
                inMonth ? 'bg-white dark:bg-black' : 'bg-stone-50 text-stone-400 dark:bg-stone-950 dark:text-stone-500'
              } ${dropDay === day ? 'outline outline-2 -outline-offset-2 outline-green-600 dark:outline-green-500' : ''}`}
            >
              <p className="flex items-center justify-between gap-1">
                <span
                  className={`inline-flex h-6 min-w-6 items-center justify-center rounded-lg px-1 text-xs font-black ${
                    isToday ? 'bg-green-600 text-white dark:bg-green-500 dark:text-black' : 'text-black dark:text-white'
                  } ${day < today && !isToday ? 'opacity-60' : ''}`}
                >
                  <span className="sr-only">{formatDay(day, lang)}</span>
                  <span aria-hidden="true">{Number(day.slice(8))}</span>
                </span>
              </p>
              {background.map((b) => (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => onOpen(b)}
                  className="block w-full truncate rounded-md bg-stone-200/70 px-1.5 py-0.5 text-left text-[10px] font-bold text-stone-700 hover:bg-stone-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:bg-stone-700"
                >
                  {itemTitle(b, lang)}
                </button>
              ))}
              {foreground.slice(0, MAX_CHIPS).map((item) => (
                <Chip key={item.key} item={item} today={today} collisions={collisions} onOpen={onOpen} draggable={!!onMove && (canDrag?.(item) ?? false)} />
              ))}
              {foreground.length > MAX_CHIPS ? (
                <button
                  type="button"
                  onClick={() => {
                    onAnchorChange(day);
                    onViewChange('week');
                  }}
                  className="w-full rounded-md px-1 text-left text-[10px] font-black uppercase tracking-[0.08em] text-green-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:text-green-400"
                >
                  {fmt(t.more, { count: foreground.length - MAX_CHIPS })}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function WeekView({ items, today, anchor, onOpen, collisions }: CalendarBoardProps) {
  const lang = useLang();
  const t = useDictionary().calendar;
  const start = startOfWeek(anchor);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <ul className="grid gap-3 lg:grid-cols-7">
      {days.map((day) => {
        const dayItems = items.filter((i) => itemCoversDay(i, day));
        return (
          <li key={day} className={`min-w-0 rounded-2xl border-2 p-3 ${day === today ? 'border-green-600 dark:border-green-500' : 'border-black dark:border-white'} ${day < today ? 'opacity-70' : ''}`}>
            <p className="mb-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">{formatDay(day, lang, { weekday: 'short', day: 'numeric', month: 'numeric' })}</p>
            {dayItems.length ? (
              <ul className="space-y-1.5">
                {dayItems.map((item) => (
                  <li key={item.key}>
                    <Chip item={item} today={today} collisions={collisions} onOpen={onOpen} draggable={false} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs font-medium text-stone-400 dark:text-stone-500">–</p>
            )}
          </li>
        );
      })}
      <li className="sr-only" aria-live="polite">
        {days.every((d) => !items.some((i) => itemCoversDay(i, d))) ? t.empty : ''}
      </li>
    </ul>
  );
}

function AgendaView({ items, agendaItems, today, onOpen, collisions }: CalendarBoardProps) {
  const lang = useLang();
  const t = useDictionary().calendar;
  const list = agendaItems ?? items;
  if (!list.length) return <p className="rounded-2xl border-2 border-dashed border-black/30 px-6 py-10 text-center text-sm font-bold text-stone-500 dark:border-white/30 dark:text-stone-400">{t.emptyFiltered}</p>;
  const groups = new Map<string, CalendarItem[]>();
  for (const item of list) {
    const key = item.startDay.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return (
    <div className="space-y-6">
      {[...groups.entries()].map(([month, monthItems]) => (
        <section key={month} aria-label={formatDay(`${month}-01`, lang, { month: 'long', year: 'numeric' })}>
          <h3 className="mb-3 text-sm font-black uppercase tracking-[0.14em] text-green-700 dark:text-green-400">{formatDay(`${month}-01`, lang, { month: 'long', year: 'numeric' })}</h3>
          <ul className="space-y-2">
            {monthItems.map((item) => {
              const reason = collisions?.get(item.key);
              const collision = reason !== undefined;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => onOpen(item)}
                    className={`grid w-full gap-1 rounded-2xl border-2 bg-white p-3 text-left transition hover:border-green-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4 dark:bg-black dark:hover:border-green-500 ${
                      item.is_tentative ? 'border-dashed' : ''
                    } ${collision ? 'border-red-600 dark:border-red-400' : 'border-black dark:border-white'} ${item.endDay < today ? 'opacity-60' : ''}`}
                  >
                    <span className="text-xs font-black tabular-nums text-stone-600 dark:text-stone-300">
                      {formatDay(item.startDay, lang, { weekday: 'short', day: 'numeric', month: 'numeric' })}
                      {item.endDay !== item.startDay ? ` – ${formatDay(item.endDay, lang, { day: 'numeric', month: 'numeric' })}` : ''}
                      <br />
                      {item.startTime ? `${item.startTime}${item.endTime ? `–${item.endTime}` : ''}` : t.allDay}
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-md border-2 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] ${CATEGORY_COLOR_CLASSES[item.category]}`}>{t.categories[item.category]}</span>
                        {item.is_tentative ? <span className="text-[10px] font-black uppercase tracking-[0.08em] text-amber-700 dark:text-amber-400">{t.tentative}</span> : null}
                        {collision ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.08em] text-red-700 dark:text-red-400">
                            <AlertTriangle size={11} aria-hidden="true" />
                            {reason === 'room' ? t.collisionRoom : t.collisionTime}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-1 block truncate font-extrabold text-black dark:text-white">{itemTitle(item, lang)}</span>
                      {item.location ? <span className="block truncate text-xs font-medium text-stone-600 dark:text-stone-300">{item.location}</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
