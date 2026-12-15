'use client';

import React, { useState } from 'react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';

const btn =
  'inline-flex items-center gap-2 rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-black uppercase tracking-[0.1em] text-black transition hover:border-green-600 hover:text-green-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 disabled:opacity-60 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400';

/** „Pomohl vám tento text?“ (WEB-040). */
export default function HelpfulRating({ slug }: { slug: string }) {
  const t = useDictionary().common.helpful;
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const send = async (helpful: boolean) => {
    setState('busy');
    try {
      const res = await fetch('/api/feedback/article', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug, helpful }), credentials: 'same-origin' });
      setState(res.ok ? 'done' : 'error');
    } catch {
      setState('error');
    }
  };
  return (
    <section aria-labelledby="helpful-title" className="space-y-3 rounded-2xl border-2 border-black p-5 print:hidden dark:border-white">
      <h2 id="helpful-title" className="text-base font-extrabold text-black dark:text-white">
        {t.question}
      </h2>
      {state === 'done' ? (
        <p role="status" className="text-sm font-bold text-green-700 dark:text-green-400">{t.thanks}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} disabled={state === 'busy'} onClick={() => void send(true)}>
            <ThumbsUp size={14} aria-hidden="true" />
            {t.yes}
          </button>
          <button type="button" className={btn} disabled={state === 'busy'} onClick={() => void send(false)}>
            <ThumbsDown size={14} aria-hidden="true" />
            {t.no}
          </button>
        </div>
      )}
      {state === 'error' ? <p role="alert" className="text-sm font-bold text-red-700 dark:text-red-400">{t.error}</p> : null}
    </section>
  );
}
