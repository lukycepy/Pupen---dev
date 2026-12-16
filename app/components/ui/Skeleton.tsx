'use client';

import React from 'react';
import { useDictionary } from '@/app/context/DictionaryContext';

/** Skeleton načítání (DEV-043): tvar karet místo holého textu; animace jen bez „omezit pohyb“, čtečka dostane text. */
export default function Skeleton({ cards = 3 }: { cards?: number }) {
  const dict = useDictionary();
  const bar = 'rounded-lg bg-stone-200 motion-safe:animate-pulse dark:bg-stone-800';
  return (
    <div role="status" aria-busy="true" className="space-y-4 py-4">
      <span className="sr-only">{dict.common.loading}</span>
      <div aria-hidden="true" className="space-y-4">
        <div className={`h-8 w-1/3 rounded-xl ${bar}`} />
        {Array.from({ length: cards }, (_, i) => (
          <div key={i} className="space-y-3 rounded-2xl border-2 border-stone-200 p-5 dark:border-stone-800">
            <div className={`h-4 w-2/3 ${bar}`} />
            <div className={`h-4 w-full ${bar}`} />
            <div className={`h-4 w-5/6 ${bar}`} />
          </div>
        ))}
      </div>
    </div>
  );
}
