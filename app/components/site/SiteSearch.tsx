'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import Dialog from '@/app/components/ui/Dialog';
import { inputClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { SEARCH_MIN_LENGTH, type SearchHit, type SearchKind } from '@/lib/site-search';

/** Globální vyhledávání přes Ctrl+K / ⌘K (WEB-003): aktuality, akce, dokumenty a FAQ podle toho, co smí návštěvník vidět. */
export default function SiteSearch() {
  const t = useDictionary().search;
  const lang = useLang();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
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
    if (!open) return;
    setQuery('');
    setHits([]);
    setIndex(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < SEARCH_MIN_LENGTH) {
      setHits([]);
      setState('idle');
      return;
    }
    const controller = new AbortController();
    setState('loading');
    const id = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&lang=${lang}`, { signal: controller.signal });
        if (!res.ok) throw new Error(String(res.status));
        setHits(((await res.json()) as { hits: SearchHit[] }).hits);
        setIndex(0);
        setState('idle');
      } catch (error) {
        if ((error as Error).name !== 'AbortError') setState('error');
      }
    }, 250);
    return () => {
      window.clearTimeout(id);
      controller.abort();
    };
  }, [query, open, lang]);

  const go = (hit: SearchHit | undefined) => {
    if (!hit) return;
    setOpen(false);
    if (hit.external) window.open(hit.href, '_blank', 'noopener,noreferrer');
    else router.push(hit.href);
  };

  return (
    <Dialog open={open} onClose={() => setOpen(false)} labelledBy={titleId}>
      <div className="p-6">
        <h2 id={titleId} className="flex items-center gap-2 text-lg font-extrabold text-black dark:text-white">
          <Search size={18} aria-hidden="true" />
          {t.title}
        </h2>
        <input
          ref={inputRef}
          type="search"
          className={`${inputClass} mt-3`}
          placeholder={t.placeholder}
          aria-label={t.placeholder}
          value={query}
          maxLength={80}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((i) => Math.min(hits.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              go(hits[index]);
            }
          }}
        />
        <div aria-live="polite" className="mt-3">
          {state === 'error' ? <p className="text-sm font-bold text-red-700 dark:text-red-400">{t.error}</p> : null}
          {state === 'idle' && query.trim().length >= SEARCH_MIN_LENGTH && hits.length === 0 ? <p className="text-sm font-bold text-stone-500 dark:text-stone-400">{t.empty}</p> : null}
          {query.trim().length < SEARCH_MIN_LENGTH ? <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{t.hint}</p> : null}
        </div>
        {hits.length ? (
          <ul className="mt-2 max-h-80 space-y-1 overflow-y-auto" role="listbox" aria-label={t.title}>
            {hits.map((h, i) => (
              <li key={`${h.kind}-${h.href}-${i}`} role="option" aria-selected={i === index}>
                <button
                  type="button"
                  onClick={() => go(h)}
                  onMouseEnter={() => setIndex(i)}
                  className={`w-full rounded-xl border-2 px-3 py-2 text-left ${i === index ? 'border-green-600 bg-green-50 dark:border-green-500 dark:bg-green-950' : 'border-transparent'}`}
                >
                  <span className="block text-[10px] font-black uppercase tracking-[0.14em] text-green-700 dark:text-green-400">{t.kinds[h.kind as SearchKind]}</span>
                  <span className="block text-sm font-extrabold text-black dark:text-white">{h.title}</span>
                  {h.snippet ? <span className="block truncate text-xs font-medium text-stone-600 dark:text-stone-300">{h.snippet}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Dialog>
  );
}
