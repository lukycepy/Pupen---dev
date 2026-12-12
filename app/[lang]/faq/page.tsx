'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { HelpCircle, Search, ChevronDown, ChevronUp, ArrowLeft } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useSitePageContent } from '@/app/[lang]/components/useSitePageContent';
import { FAQ_CATEGORY_KEYS, foldText, isFaqCategoryKey } from '@/lib/faq/categories';

type FaqRow = {
  id: string;
  question: string;
  answer: string;
  question_en?: string | null;
  answer_en?: string | null;
  category?: string | null;
  sort_order?: number | null;
};

const ALL = '__all__';

export default function FaqPage() {
  const params = useParams();
  const lang = (params?.lang as string) === 'en' ? 'en' : 'cs';
  const page = useSitePageContent('faq', lang);
  const t = useDictionary().faqPage;
  const catLabels = t.categories as Record<string, string>;

  const [faqs, setFaqs] = useState<FaqRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>(ALL);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    try {
      setQuery(new URLSearchParams(window.location.search).get('q') || '');
    } catch {}
  }, []);

  useEffect(() => {
    let mounted = true;
    supabase
      .from('faqs')
      .select('id, question, answer, question_en, answer_en, category, sort_order')
      .eq('is_public', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .then(({ data, error }) => {
        if (!mounted) return;
        setFaqs(error ? [] : ((data as FaqRow[]) || []));
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const labelOf = (c: string | null | undefined) => (c ? (isFaqCategoryKey(c) ? catLabels[c] : c) : '');

  const categories = useMemo(() => {
    const present = new Set((faqs || []).map((f) => (f.category || '').trim()).filter(Boolean));
    const known = FAQ_CATEGORY_KEYS.filter((k) => present.has(k));
    const legacy = [...present].filter((c) => !isFaqCategoryKey(c)).sort((a, b) => a.localeCompare(b));
    return [ALL, ...known, ...legacy];
  }, [faqs]);

  const filtered = useMemo(() => {
    const q = foldText(query.trim());
    return (faqs || []).filter((f) => {
      if (category !== ALL && (f.category || '') !== category) return false;
      if (!q) return true;
      const question = (lang === 'en' && f.question_en ? f.question_en : f.question) || '';
      const answer = (lang === 'en' && f.answer_en ? f.answer_en : f.answer) || '';
      return foldText(`${question}\n${answer}\n${labelOf(f.category)}`).includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, faqs, lang, query]);

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-950 pt-24 pb-32">
      <div className="max-w-6xl mx-auto px-6">
        {page.html ? (
          <div className="bg-white dark:bg-stone-900 border border-stone-100 dark:border-stone-800 rounded-[2.5rem] p-8 md:p-10 shadow-sm mb-8">
            {page.title ? <div className="text-2xl md:text-4xl font-black text-stone-900 dark:text-white tracking-tight mb-6">{page.title}</div> : null}
            <div className="prose prose-stone dark:prose-invert max-w-none" dangerouslySetInnerHTML={{ __html: page.html }} />
          </div>
        ) : null}
        <header className="mb-12">
          <Link href={`/${lang}`} className="inline-flex items-center gap-2 text-stone-500 dark:text-stone-400 font-bold hover:text-green-600 transition mb-6 group">
            <ArrowLeft size={18} className="group-hover:-translate-x-1 transition-transform" /> {t.backHome}
          </Link>
          <div className="flex items-center gap-4 mb-4">
            <div className="p-3 bg-green-100 dark:bg-green-950 text-green-600 dark:text-green-400 rounded-2xl shadow-sm">
              <HelpCircle size={32} />
            </div>
            <h1 className="text-4xl md:text-6xl font-black text-stone-900 dark:text-white tracking-tighter">{t.title}</h1>
          </div>
          <p className="text-stone-500 dark:text-stone-400 text-lg max-w-2xl font-medium">{t.subtitle}</p>
        </header>

        <div className="bg-white dark:bg-stone-900 p-6 rounded-[2rem] border border-stone-100 dark:border-stone-800 shadow-sm">
          <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-center">
            <label className="relative">
              <span className="sr-only">{t.search}</span>
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400" size={18} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.search}
                type="search"
                className="w-full bg-stone-50 dark:bg-stone-950 border border-stone-100 dark:border-stone-700 rounded-2xl pl-11 pr-4 py-4 text-sm font-bold text-stone-700 dark:text-stone-100 placeholder:text-stone-400 focus:ring-2 focus:ring-green-500 transition outline-none"
              />
            </label>
            <div className="flex gap-2 overflow-x-auto no-scrollbar py-1" role="group" aria-label={t.categoryLabel}>
              {categories.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={category === c}
                  onClick={() => {
                    setCategory(c);
                    setExpandedId(null);
                  }}
                  className={`shrink-0 px-5 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all border ${
                    category === c
                      ? 'bg-green-600 text-white border-green-600'
                      : 'bg-white dark:bg-stone-950 text-stone-500 dark:text-stone-300 border-stone-100 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-500'
                  }`}
                >
                  {c === ALL ? t.all : labelOf(c)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-8 space-y-3" aria-live="polite">
          {loading ? (
            <div className="bg-white dark:bg-stone-900 rounded-[2rem] border border-stone-100 dark:border-stone-800 p-8 text-stone-400 font-bold uppercase tracking-widest text-xs">{t.loading}</div>
          ) : filtered.length === 0 ? (
            <div className="bg-white dark:bg-stone-900 rounded-[2rem] border border-dashed border-stone-200 dark:border-stone-700 p-12 text-center text-stone-500 dark:text-stone-400 font-bold uppercase tracking-widest text-xs">{t.noResults}</div>
          ) : (
            filtered.map((f) => {
              const q = (lang === 'en' && f.question_en ? f.question_en : f.question) || '';
              const a = (lang === 'en' && f.answer_en ? f.answer_en : f.answer) || '';
              const open = expandedId === f.id;
              return (
                <div key={f.id} className="bg-white dark:bg-stone-900 rounded-[2rem] border border-stone-100 dark:border-stone-800 overflow-hidden shadow-sm">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setExpandedId(open ? null : f.id)}
                    className="w-full p-6 text-left flex items-start justify-between gap-4 hover:bg-stone-50 dark:hover:bg-stone-800 transition"
                  >
                    <div>
                      <div className="text-sm font-black text-stone-900 dark:text-white leading-snug">{q}</div>
                      {f.category ? (
                        <div className="mt-2 inline-flex items-center rounded-xl bg-stone-50 dark:bg-stone-950 px-3 py-1 text-[9px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400 border border-stone-100 dark:border-stone-700">
                          {labelOf(f.category)}
                        </div>
                      ) : null}
                    </div>
                    {open ? <ChevronUp size={18} className="text-green-600 shrink-0 mt-0.5" /> : <ChevronDown size={18} className="text-stone-400 shrink-0 mt-0.5" />}
                  </button>
                  {open ? <div className="px-6 pb-6 text-sm text-stone-600 dark:text-stone-300 leading-relaxed whitespace-pre-line">{a}</div> : null}
                </div>
              );
            })
          )}
        </div>

        <div className="mt-12 bg-white dark:bg-stone-900 rounded-[2rem] border border-stone-100 dark:border-stone-800 p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div>
            <div className="text-[10px] font-black uppercase tracking-[0.3em] text-stone-500 dark:text-stone-400">{t.stillNeedHelp}</div>
            <div className="mt-2 text-lg font-black text-stone-900 dark:text-white">{t.writeUs}</div>
          </div>
          <Link
            href={`/${lang}/kontakt`}
            className="inline-flex items-center justify-center bg-stone-900 dark:bg-white text-white dark:text-black px-6 py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-green-600 dark:hover:bg-green-500 transition"
          >
            {t.contact}
          </Link>
        </div>
      </div>
    </div>
  );
}
