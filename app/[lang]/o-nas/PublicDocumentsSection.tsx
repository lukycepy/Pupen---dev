'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Download, Search } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';

type Doc = { id: string; title: string; titleEn: string | null; category: string | null; publishedAt: string | null };

/** Transparentní spolek: veřejné dokumenty (stanovy, zápisy, výroční zprávy) ke stažení. */
export default function PublicDocumentsSection({ lang }: { lang: string }) {
  const t = useDictionary().publicDocs;
  const en = lang === 'en';
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    let alive = true;
    fetch('/api/public/documents')
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((j) => alive && setDocs(Array.isArray(j.items) ? j.items : []))
      .catch(() => alive && setDocs([]));
    return () => {
      alive = false;
    };
  }, []);
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const m = new Map<string, Doc[]>();
    for (const d of docs || []) {
      const title = (en && d.titleEn) || d.title;
      if (needle && !`${title} ${d.category || ''}`.toLowerCase().includes(needle)) continue;
      const key = d.category || t.otherCategory;
      m.set(key, [...(m.get(key) || []), d]);
    }
    return [...m.entries()];
  }, [docs, q, en, t.otherCategory]);

  return (
    <section id="dokumenty" className="py-20 bg-stone-50 dark:bg-stone-950 border-t border-stone-200 dark:border-stone-800">
      <div className="max-w-5xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="text-3xl font-bold text-black dark:text-white flex items-center gap-3"><FileText className="text-green-600" /> {t.title}</h2>
            <p className="mt-2 text-stone-600 dark:text-stone-300">{t.subtitle}</p>
          </div>
          {docs && docs.length > 5 ? (
            <label className="relative">
              <span className="sr-only">{t.search}</span>
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} className="rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 pl-9 pr-4 py-2.5 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500" />
            </label>
          ) : null}
        </div>
        {docs === null ? (
          <div className="h-24 rounded-3xl bg-stone-200/60 dark:bg-stone-800/60 animate-pulse" />
        ) : !groups.length ? (
          <p className="rounded-3xl border border-dashed border-stone-300 dark:border-stone-700 p-8 text-center text-sm font-bold text-stone-500 dark:text-stone-400">{t.empty}</p>
        ) : (
          <div className="grid gap-6 md:grid-cols-2">
            {groups.map(([cat, items]) => (
              <div key={cat} className="rounded-3xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-5">
                <h3 className="text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400 mb-3">{cat}</h3>
                <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                  {items.map((d) => (
                    <li key={d.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-bold text-stone-900 dark:text-white truncate">{(en && d.titleEn) || d.title}</div>
                        {d.publishedAt ? <div className="text-xs text-stone-500 dark:text-stone-400">{new Date(d.publishedAt).toLocaleDateString(en ? 'en-GB' : 'cs-CZ')}</div> : null}
                      </div>
                      <a href={`/api/public/documents/${d.id}`} className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 px-3 py-2 text-[10px] font-black uppercase tracking-widest text-stone-700 dark:text-stone-200 hover:bg-green-50 dark:hover:bg-green-950 hover:text-green-700 dark:hover:text-green-300 transition">
                        <Download size={14} /> {t.download}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
