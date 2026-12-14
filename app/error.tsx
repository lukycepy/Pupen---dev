'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import ErrorScreen, { useChunkReload } from '@/app/components/site/ErrorScreen';
import cs from '@/dictionaries/cs.json';
import en from '@/dictionaries/en.json';
import type { Dictionary } from '@/lib/dictionary-types';

/** Kořenová chyba 500 mimo /[lang] (bez DictionaryContext): jazyk podle URL, jinak čeština. */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  useChunkReload(error);
  const lang = typeof window !== 'undefined' && window.location.pathname.split('/')[1] === 'en' ? 'en' : 'cs';
  return <ErrorScreen kind="500" lang={lang} dict={(lang === 'en' ? en : cs) as Dictionary} digest={error?.digest} onRetry={reset} />;
}
