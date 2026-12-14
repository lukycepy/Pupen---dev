'use client';

import { useEffect, useState } from 'react';
import ErrorScreen from '@/app/components/site/ErrorScreen';
import cs from '@/dictionaries/cs.json';
import en from '@/dictionaries/en.json';
import type { Dictionary, Locale } from '@/lib/dictionary-types';

/** Kořenová 404 mimo /[lang]: jazyk podle URL nebo cookie NEXT_LOCALE (WEB-029). */
export default function GlobalNotFound() {
  const [lang, setLang] = useState<Locale>('cs');
  useEffect(() => {
    const fromUrl = window.location.pathname.split('/')[1];
    const fromCookie = document.cookie.split('; ').find((row) => row.startsWith('NEXT_LOCALE='))?.split('=')[1];
    setLang(fromUrl === 'en' || (fromUrl !== 'cs' && fromCookie === 'en') ? 'en' : 'cs');
  }, []);
  return <ErrorScreen kind="404" lang={lang} dict={(lang === 'en' ? en : cs) as Dictionary} />;
}
