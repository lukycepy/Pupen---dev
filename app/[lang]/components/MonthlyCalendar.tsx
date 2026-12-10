'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from 'lucide-react';

interface CalendarProps {
  events: any[];
  lang: string;
  value?: Date;
  onChange?: (next: Date) => void;
}

type CalendarCell = {
  date: Date;
  day: number;
  inMonth: boolean;
  key: string;
};

// Pořadí odpovídá Date.getDay() (0 = neděle).
const WEEKDAYS_CS = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad2 = (n: number) => String(n).padStart(2, '0');
const ymdOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const toYmd = (v: any) => {
  if (!v) return '';
  if (typeof v === 'string') return v.slice(0, 10);
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return ymdOf(d);
};

/**
 * Index prvního dne týdne: čeština (ČSN ISO 8601) začíná pondělím,
 * angličtina (en-US) nedělí.
 */
export function weekStartsOn(lang: string): 0 | 1 {
  return lang === 'cs' ? 1 : 0;
}

/** Popisky sloupců v pořadí podle začátku týdne. */
export function weekdayLabels(lang: string): string[] {
  const base = lang === 'cs' ? WEEKDAYS_CS : WEEKDAYS_EN;
  const start = weekStartsOn(lang);
  return base.slice(start).concat(base.slice(0, start));
}

/**
 * Celé týdny pokrývající daný měsíc, včetně doplňkových dnů z předchozího
 * a následujícího měsíce.
 */
export function buildMonthGrid(year: number, month: number, lang: string): CalendarCell[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() - weekStartsOn(lang) + 7) % 7;
  const totalDays = new Date(year, month + 1, 0).getDate();
  const cellCount = Math.ceil((offset + totalDays) / 7) * 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < cellCount; i++) {
    const date = new Date(year, month, 1 - offset + i);
    cells.push({ date, day: date.getDate(), inMonth: date.getMonth() === month, key: ymdOf(date) });
  }
  return cells;
}

export default function MonthlyCalendar({ events, lang, value, onChange }: CalendarProps) {
  const [internalDate, setInternalDate] = useState(new Date());
  const currentDate = value || internalDate;
  const setCurrentDate = (next: Date) => {
    if (onChange) onChange(next);
    else setInternalDate(next);
  };

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));

  const monthName = currentDate.toLocaleString(lang === 'cs' ? 'cs-CZ' : 'en-US', { month: 'long' });
  const displayDays = weekdayLabels(lang);
  const cells = buildMonthGrid(year, month, lang);
  const todayYmd = ymdOf(new Date());

  const eventsByDay = new Map<string, any[]>();
  for (const ev of events) {
    const key = toYmd(ev?.date);
    if (!key) continue;
    const list = eventsByDay.get(key);
    if (list) list.push(ev);
    else eventsByDay.set(key, [ev]);
  }

  // Pozn.: globals.css převádí šedé texty (text-zinc-400/500 apod.) na plnou
  // barvu textu (binární černobílý design), proto tlumení řešíme přes opacity.
  return (
    <div className="bg-white dark:bg-black text-zinc-900 dark:text-white rounded-[2.5rem] border-2 border-black dark:border-white overflow-hidden">
      <header className="bg-white dark:bg-black text-zinc-900 dark:text-white p-6 md:p-8 flex items-center justify-between gap-4 border-b-2 border-black dark:border-white">
        <div className="flex items-center gap-4 min-w-0">
          <div className="p-3 rounded-2xl border-2 border-green-600 dark:border-green-400 text-green-600 dark:text-green-400 shrink-0">
            <CalendarIcon size={24} aria-hidden="true" />
          </div>
          <h3 className="text-2xl font-black capitalize truncate" aria-live="polite">
            {monthName} {year}
          </h3>
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            type="button"
            onClick={prevMonth}
            aria-label={lang === 'en' ? 'Previous month' : 'Předchozí měsíc'}
            className="p-3 rounded-xl border-2 border-black dark:border-white text-zinc-900 dark:text-white hover:bg-green-600 hover:text-white hover:border-green-600 transition"
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={nextMonth}
            aria-label={lang === 'en' ? 'Next month' : 'Následující měsíc'}
            className="p-3 rounded-xl border-2 border-black dark:border-white text-zinc-900 dark:text-white hover:bg-green-600 hover:text-white hover:border-green-600 transition"
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="p-4 md:p-8">
        <div className="grid grid-cols-7 mb-3">
          {displayDays.map((d) => (
            <div
              key={d}
              className="text-center text-[10px] font-black uppercase tracking-widest text-zinc-900 dark:text-white opacity-60 py-2"
            >
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 rounded-2xl overflow-hidden border-2 border-black dark:border-white">
          {cells.map((cell, idx) => {
            const dayEvents = cell.inMonth ? eventsByDay.get(cell.key) || [] : [];
            const isToday = cell.key === todayYmd;
            const hasEvents = dayEvents.length > 0;
            const isLastCol = idx % 7 === 6;
            const isLastRow = idx >= cells.length - 7;

            const cellBg = cell.inMonth
              ? hasEvents
                ? 'bg-green-50 dark:bg-green-950'
                : 'bg-white dark:bg-black'
              : 'bg-black/[0.04] dark:bg-white/[0.06]';

            const numberClass = isToday
              ? 'bg-green-600 text-white border-green-600 dark:bg-green-500 dark:border-green-500'
              : hasEvents
                ? 'border-green-600 dark:border-green-400 text-green-700 dark:text-green-300'
                : cell.inMonth
                  ? 'border-transparent text-zinc-900 dark:text-white'
                  : 'border-transparent text-zinc-400 dark:text-zinc-500 opacity-40';

            return (
              <div
                key={cell.key}
                className={`min-h-[84px] md:min-h-[140px] p-1.5 md:p-3 ${cellBg} border-black/15 dark:border-white/20 ${isLastCol ? '' : 'border-r'} ${isLastRow ? '' : 'border-b'}`}
              >
                <span
                  className={`inline-flex w-8 h-8 items-center justify-center rounded-full text-sm font-black mb-1.5 border-2 ${numberClass}`}
                  aria-current={isToday ? 'date' : undefined}
                >
                  {cell.day}
                </span>
                {hasEvents && (
                  <div className="space-y-1">
                    {dayEvents.map((ev) => (
                      <Link
                        key={ev.id}
                        href={`/${lang}/akce/${ev.id}`}
                        className="block bg-transparent text-green-700 dark:text-green-300 p-1.5 rounded-lg text-[9px] font-bold leading-tight border-2 border-green-600 dark:border-green-400 truncate hover:bg-green-600 hover:text-white dark:hover:bg-green-600 dark:hover:text-white transition-colors"
                      >
                        {ev.time && <span className="mr-1 opacity-70">{ev.time}</span>}
                        {lang === 'en' && ev.title_en ? ev.title_en : ev.title}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
