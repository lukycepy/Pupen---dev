import type { Verdict } from '@/lib/voting';

/**
 * Barvy štítku verdiktu. Záměrně mimo `ResultBars.tsx` ('use client'): serverové stránky (archiv hlasování)
 * by z klientského modulu dostaly místo objektu jen klientskou referenci.
 */
export const verdictTone: Record<Verdict, string> = {
  approved: 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black',
  decided: 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black',
  rejected: 'border-red-600 bg-red-600 text-white dark:border-red-500 dark:bg-red-500 dark:text-black',
  inquorate: 'border-amber-600 bg-amber-500 text-black dark:border-amber-400 dark:bg-amber-400 dark:text-black',
  tie: 'border-black bg-white text-black dark:border-white dark:bg-black dark:text-white',
  no_votes: 'border-black bg-white text-black dark:border-white dark:bg-black dark:text-white',
};
