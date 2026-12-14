'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import ErrorScreen, { useChunkReload } from '@/app/components/site/ErrorScreen';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';

/** Chyba 500 v jazykových routách (WEB-029). Layout se slovníkem zůstává, takže texty jdou přes DictionaryContext. */
export default function LangError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const dict = useDictionary();
  const lang = useLang();
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  useChunkReload(error);
  return <ErrorScreen kind="500" lang={lang} dict={dict} digest={error?.digest} onRetry={reset} />;
}
