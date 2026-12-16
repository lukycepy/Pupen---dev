'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';

/** „Mohlo by tě zajímat“ podle minulých účastí (AI-030). */
export default function RecommendCard() {
  const t = useDictionary().aiPage;
  const lang = useLang();
  const query = useQuery({ queryKey: ['ai', 'recommend'], queryFn: () => authFetch<{ events: { id: string; slug: string; title_cs: string; title_en: string }[] }>('/api/ai/recommend'), retry: false });
  if (!query.data?.events.length) return null;
  return (
    <section className="space-y-2 rounded-2xl border-2 border-black p-5 text-black dark:border-white dark:text-white">
      <h2 className="text-xl font-extrabold">{t.recommended}</h2>
      {query.data.events.map((e) => <Link key={e.id} href={`/${lang}/akce/${e.slug}`} className="block text-sm font-bold underline">{(lang === 'en' && e.title_en) || e.title_cs}</Link>)}
    </section>
  );
}
