'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { supabase } from '@/lib/supabase';
import Skeleton from '@/app/[lang]/components/Skeleton';

/** Záložka Rychlá pomoc: veřejné FAQ a odkaz na kontakt. */
export default function HelpTab({ lang, hidden, active }: { lang: 'cs' | 'en'; hidden: boolean; active: boolean }) {
  const t = useDictionary().helpWidget;
  const [faqs, setFaqs] = useState<any[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!active || faqs.length > 0) return;
    let isMounted = true;
    const run = async () => {
      setIsLoading(true);
      const { data } = await supabase
        .from('faqs')
        .select('*')
        .eq('is_public', true)
        .order('sort_order', { ascending: true });
      if (isMounted && data) setFaqs(data);
      if (isMounted) setIsLoading(false);
    };
    run();
    return () => { isMounted = false; };
  }, [faqs.length, active]);

  return (
    <div role="tabpanel" hidden={hidden} className="flex min-h-0 flex-1 flex-col">
      <h3 className="px-4 py-2 text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400">{t.faqTitle}</h3>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-stone-50 p-4 dark:bg-stone-950">
        {isLoading ? (
          <div className="py-8 space-y-3">
            <Skeleton className="h-5 w-full rounded-xl" />
            <Skeleton className="h-5 w-11/12 rounded-xl" />
            <Skeleton className="h-5 w-10/12 rounded-xl" />
            <Skeleton className="h-5 w-9/12 rounded-xl" />
          </div>
        ) : faqs.length > 0 ? (
          faqs.map((faq) => (
            <div key={faq.id} className="bg-white rounded-2xl border border-stone-100 overflow-hidden shadow-sm dark:border-stone-800 dark:bg-stone-900">
              <button 
                onClick={() => setExpandedId(expandedId === faq.id ? null : faq.id)}
                aria-expanded={expandedId === faq.id}
                aria-controls={`faq-panel-${faq.id}`}
                className="w-full p-4 text-left flex items-center justify-between gap-3 hover:bg-stone-50 transition dark:hover:bg-stone-800"
              >
                <span className="text-sm font-bold text-stone-700 dark:text-stone-100">
                  {lang === 'en' && faq.question_en ? faq.question_en : faq.question}
                </span>
                {expandedId === faq.id ? <ChevronUp size={16} className="text-green-600" aria-hidden="true" /> : <ChevronDown size={16} className="text-stone-300" aria-hidden="true" />}
              </button>
              {expandedId === faq.id && (
                <div id={`faq-panel-${faq.id}`} className="px-4 pb-4 text-xs text-stone-500 leading-relaxed dark:text-stone-300 animate-in fade-in slide-in-from-top-1 duration-200">
                  {lang === 'en' && faq.answer_en ? faq.answer_en : faq.answer}
                </div>
              )}
            </div>
          ))
        ) : (
          <p className="text-center text-xs text-stone-400 py-10">{t.empty}</p>
        )}
      </div>
      <div className="border-t border-stone-100 p-4 text-center dark:border-stone-800">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-stone-500 dark:text-stone-400">{t.notFound}</p>
        <Link href={`/${lang}/kontakt`} className="inline-block rounded-xl bg-green-700 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white transition hover:bg-green-600">
          {t.contact}
        </Link>
      </div>
    </div>
  );
}
