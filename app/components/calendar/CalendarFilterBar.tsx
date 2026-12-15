'use client';

import React from 'react';
import { Search, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { checkboxClass, inputClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { CALENDAR_CATEGORIES, CALENDAR_ROOMS, CALENDAR_SCOPES, type CalendarFilters } from '@/lib/calendar';

/** Fulltext (CAL-002), typ (CAL-005), působnost (CAL-003), místnost (CAL-004), štítky (CAL-041), archiv (CAL-040). */
export default function CalendarFilterBar({ filters, onChange, availableTags }: { filters: CalendarFilters; onChange: (f: CalendarFilters) => void; availableTags: string[] }) {
  const t = useDictionary().calendar;
  const searchId = React.useId();
  const archiveId = React.useId();

  const toggle = <K extends 'categories' | 'scopes' | 'rooms' | 'tags'>(key: K, value: CalendarFilters[K][number]) => {
    const list = filters[key] as string[];
    const next = list.includes(value as string) ? list.filter((v) => v !== value) : [...list, value as string];
    onChange({ ...filters, [key]: next });
  };
  const chip = (on: boolean) =>
    `rounded-full border-2 px-3 py-1 text-[11px] font-black uppercase tracking-[0.08em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
      on
        ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
        : 'border-black bg-white text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400'
    }`;
  const active = filters.q || filters.categories.length || filters.scopes.length || filters.rooms.length || filters.tags.length || filters.archive;

  const group = (label: string, children: React.ReactNode) => (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[10px] font-black uppercase tracking-[0.16em] text-stone-500 dark:text-stone-400">{label}</span>
      {children}
    </div>
  );

  return (
    <section aria-label={t.filtersLabel} className="space-y-3 rounded-2xl border-2 border-black bg-white p-4 dark:border-white dark:bg-black">
      <div className="relative">
        <label htmlFor={searchId} className="sr-only">
          {t.searchLabel}
        </label>
        <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500" aria-hidden="true" />
        <input
          id={searchId}
          type="search"
          value={filters.q}
          maxLength={100}
          placeholder={t.searchPlaceholder}
          onChange={(e) => onChange({ ...filters, q: e.target.value })}
          className={`${inputClass} pl-10`}
        />
      </div>
      {group(
        t.categoryFilter,
        CALENDAR_CATEGORIES.map((c) => (
          <button key={c} type="button" aria-pressed={filters.categories.includes(c)} className={chip(filters.categories.includes(c))} onClick={() => toggle('categories', c)}>
            {t.categories[c]}
          </button>
        )),
      )}
      {group(
        t.scopeFilter,
        CALENDAR_SCOPES.map((s) => (
          <button key={s} type="button" aria-pressed={filters.scopes.includes(s)} className={chip(filters.scopes.includes(s))} onClick={() => toggle('scopes', s)}>
            {t.scopes[s]}
          </button>
        )),
      )}
      {group(
        t.roomFilter,
        CALENDAR_ROOMS.map((r) => (
          <button key={r.key} type="button" aria-pressed={filters.rooms.includes(r.key)} className={chip(filters.rooms.includes(r.key))} onClick={() => toggle('rooms', r.key)}>
            {r.label}
          </button>
        )),
      )}
      {availableTags.length
        ? group(
            t.tagFilter,
            availableTags.map((tag) => (
              <button key={tag} type="button" aria-pressed={filters.tags.includes(tag)} className={chip(filters.tags.includes(tag))} onClick={() => toggle('tags', tag)}>
                #{tag}
              </button>
            )),
          )
        : null}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <label htmlFor={archiveId} className="flex items-center gap-2 text-sm font-bold text-black dark:text-white">
          <input id={archiveId} type="checkbox" className={checkboxClass} checked={filters.archive} onChange={(e) => onChange({ ...filters, archive: e.target.checked })} />
          {t.archive}
        </label>
        {active ? (
          <button type="button" className={smallButtonClass} onClick={() => onChange({ q: '', categories: [], scopes: [], rooms: [], tags: [], archive: false })}>
            <X size={14} aria-hidden="true" />
            {t.reset}
          </button>
        ) : null}
      </div>
    </section>
  );
}
