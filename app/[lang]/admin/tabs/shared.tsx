'use client';

import React from 'react';
import { RefreshCw } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import Notice from '@/app/components/ui/Notice';
import { smallButtonClass } from '@/app/components/ui/formStyles';

export const cardClass = 'rounded-[2rem] border-2 border-black bg-white p-6 sm:p-8 dark:border-white dark:bg-black';
export const cardTitleClass = 'text-lg font-extrabold tracking-tight text-black sm:text-xl dark:text-white';

export function Loading() {
  const dict = useDictionary();
  return (
    <p role="status" className="py-10 text-center text-sm font-bold text-stone-500 dark:text-stone-400">
      {dict.common.loading}
    </p>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const t = useDictionary().admin.states;
  return (
    <div className="space-y-4">
      <Notice tone="error">
        {t.loadError} {message}
      </Notice>
      <button type="button" onClick={onRetry} className={smallButtonClass}>
        <RefreshCw size={14} aria-hidden="true" />
        {t.retry}
      </button>
    </div>
  );
}

/** Název modulu ze slovníku, neznámý klíč se zobrazí tak, jak je. */
export function useModuleName() {
  const names = useDictionary().admin.moduleNames as Record<string, string>;
  return (key: string) => names[key] ?? key;
}

export function formatDateTime(value: string, lang: string) {
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
  } catch {
    return value;
  }
}
