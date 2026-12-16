'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import type { PhoneContact } from '@/lib/board';

export default function PhoneSearch() {
  const t = useDictionary().boardPage.phone;
  const [q, setQ] = useState('');
  const query = useQuery({ queryKey: ['phone', q], queryFn: () => authFetch<{ contacts: (PhoneContact & { id: string })[] }>(`/api/board/phone?q=${encodeURIComponent(q)}`), enabled: q.trim().length >= 2 });
  return (
    <div className="workspace mx-auto max-w-2xl space-y-4 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      <label className={labelClass}>{t.search}<input type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={60} className={inputClass} /></label>
      {query.isError ? <Notice tone="error">{t.error}</Notice> : null}
      {query.data && !query.data.contacts.length ? <p className="text-sm font-bold">{t.empty}</p> : null}
      {query.data?.contacts.map((c) => (
        <article key={c.id} className="rounded-xl border-2 border-black p-3 text-sm dark:border-white">
          <h2 className="font-extrabold">{c.name}</h2>
          <p>{[c.department, c.room].filter(Boolean).join(' · ')}</p>
          <p className="flex flex-wrap gap-3 font-bold">
            {c.extension ? <span>{t.extension} {c.extension}</span> : null}
            {c.phone ? <a href={`tel:${c.phone.replace(/[^+\d]/g, '')}`} className="underline">{c.phone}</a> : null}
            {c.email ? <a href={`mailto:${c.email}`} className="underline">{c.email}</a> : null}
          </p>
        </article>
      ))}
    </div>
  );
}
