'use client';

import React, { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Search } from 'lucide-react';
import RichText from '@/app/components/content/RichText';
import { activePillClass, pillClass } from '@/app/components/content/PageIntro';
import { inputClass, labelClass, secondaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { FAQ_CATEGORIES, pick, type FaqCategory, type FaqItem } from '@/lib/content';
import { fmt } from '@/lib/format';

const normalize = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function FaqList({ items, contactHref }: { items: FaqItem[]; contactHref: string | null }) {
  const lang = useLang();
  const dict = useDictionary();
  const t = dict.faqPage;
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<FaqCategory | null>(null);

  const categories = FAQ_CATEGORIES.filter((c) => items.some((i) => i.category === c));
  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return items.filter((i) => {
      if (category && i.category !== category) return false;
      if (!q) return true;
      return normalize(`${pick(i, 'question', lang)} ${pick(i, 'answer', lang)}`).includes(q);
    });
  }, [items, query, category, lang]);

  return (
    <div className="space-y-6">
      <div>
        <label htmlFor={searchId} className={labelClass}>
          {t.searchLabel}
        </label>
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" aria-hidden="true" />
          <input id={searchId} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.searchPlaceholder} className={`${inputClass} pl-11`} />
        </div>
      </div>

      {categories.length > 1 ? (
        <div role="group" aria-label={t.categoryLabel} className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!category} onClick={() => setCategory(null)} className={!category ? activePillClass : pillClass}>
            {t.allCategories}
          </button>
          {categories.map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={category === c ? activePillClass : pillClass}>
              {dict.taxonomy.faqCategories[c]}
            </button>
          ))}
        </div>
      ) : null}

      <p role="status" aria-live="polite" className="text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">
        {filtered.length ? fmt(t.results, { count: filtered.length }) : t.noResults}
      </p>

      <ul className="space-y-3">
        {filtered.map((item) => (
          <li key={item.id}>
            <details className="group rounded-[1.5rem] border-2 border-black bg-white open:border-green-600 dark:border-white dark:bg-black dark:open:border-green-500">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-[1.5rem] px-6 py-4 font-extrabold text-black focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:text-white [&::-webkit-details-marker]:hidden">
                <span>{pick(item, 'question', lang)}</span>
                <ChevronDown size={18} className="shrink-0 transition group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="px-6 pb-6">
                <RichText text={pick(item, 'answer', lang)} className="text-sm" />
              </div>
            </details>
          </li>
        ))}
      </ul>

      {contactHref ? (
        <Link href={contactHref} className={secondaryButtonClass}>
          {t.contactCta}
        </Link>
      ) : null}
    </div>
  );
}
