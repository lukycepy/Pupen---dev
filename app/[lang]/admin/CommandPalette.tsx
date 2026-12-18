'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import Dialog from '@/app/components/ui/Dialog';
import { useDictionary } from '@/app/context/DictionaryContext';
import { inputClass } from '@/app/components/ui/formStyles';
import { authFetch } from '@/lib/auth-fetch';

export type PaletteItem = { key: string; label: string; onSelect: () => void };

/** Odstraní diakritiku a velikost písmen, ať „zpravy“ najde „Zprávy“. */
export function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function filterPalette<T extends { label: string }>(items: T[], query: string): T[] {
  const q = normalizeSearch(query);
  if (!q) return items;
  return items.filter((i) => normalizeSearch(i.label).includes(q));
}

/**
 * Command palette administrace (ADM-033): Ctrl+K / ⌘K otevře hledání a skok mezi záložkami.
 * Položky dostane z AdminShellu jen pro záložky, ke kterým má správce oprávnění.
 */
export default function CommandPalette({ items, onTab }: { items: PaletteItem[]; onTab?: (tab: string) => void }) {
  const t = useDictionary().admin.palette;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = React.useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
      const id = window.setTimeout(() => inputRef.current?.focus(), 0);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  const [records, setRecords] = useState<PaletteItem[]>([]);
  // Hledání záznamů (uživatelé, aktuality, akce, objednávky): zpožděné, od 2 znaků.
  useEffect(() => {
    if (!open || !onTab || query.trim().length < 2) {
      setRecords([]);
      return;
    }
    const id = window.setTimeout(() => {
      authFetch<{ hits: { key: string; label: string; tab: string }[] }>(`/api/admin/search?q=${encodeURIComponent(query.trim())}`)
        .then((r) => setRecords(r.hits.map((h) => ({ key: h.key, label: h.label, onSelect: () => onTab(h.tab) }))))
        .catch(() => setRecords([]));
    }, 250);
    return () => window.clearTimeout(id);
  }, [query, open, onTab]);

  const results = useMemo(() => [...filterPalette(items, query), ...records], [items, query, records]);
  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    setOpen(false);
    item.onSelect();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mb-4 inline-flex items-center gap-2 rounded-xl border-2 border-black px-3 py-2 text-[11px] font-black uppercase tracking-[0.1em] text-black hover:border-green-600 hover:text-green-700 dark:border-white dark:text-white dark:hover:border-green-500 dark:hover:text-green-400"
      >
        <Search size={14} aria-hidden="true" />
        {t.open}
        <kbd className="rounded border border-stone-400 px-1 text-[10px] dark:border-stone-500">Ctrl K</kbd>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} labelledBy={titleId}>
        <div className="p-6">
        <h2 id={titleId} className="text-lg font-extrabold text-black dark:text-white">
          {t.title}
        </h2>
        <input
          ref={inputRef}
          type="search"
          className={`${inputClass} mt-3`}
          placeholder={t.placeholder}
          aria-label={t.placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((i) => Math.min(results.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              run(results[index]);
            }
          }}
        />
        {results.length === 0 ? (
          <p className="mt-4 text-sm font-bold text-stone-500 dark:text-stone-400">{t.empty}</p>
        ) : (
          <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto" role="listbox" aria-label={t.title}>
            {results.map((item, i) => (
              <li key={item.key} role="option" aria-selected={i === index}>
                <button
                  type="button"
                  onClick={() => run(item)}
                  onMouseEnter={() => setIndex(i)}
                  className={`w-full rounded-xl border-2 px-3 py-2 text-left text-sm font-bold ${i === index ? 'border-green-600 bg-green-50 text-green-800 dark:border-green-500 dark:bg-green-950 dark:text-green-300' : 'border-transparent text-black dark:text-white'}`}
                >
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
        )}
        </div>
      </Dialog>
    </>
  );
}
