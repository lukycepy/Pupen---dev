'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { SEMESTER_MONTHS, type heatmap } from '@/lib/calendar-extras';
import { EditorCard } from './editor';

/** Hustota akcí po semestrech (CAL-045). */
export default function CalendarHeatmap() {
  const t = useDictionary().extrasPage.heatmap;
  const lang = useLang();
  const query = useQuery({ queryKey: ['admin', 'calendar', 'heatmap'], queryFn: () => authFetch<{ rows: ReturnType<typeof heatmap> }>('/api/admin/calendar/heatmap') });
  if (!query.data?.rows.length) return null;
  const month = (m: number) => new Date(2000, m - 1, 1).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague', month: 'short' });
  return (
    <EditorCard title={t.title}>
      {query.data.rows.map((r) => (
        <div key={`${r.year}-${r.semester}`} className="flex flex-wrap items-center gap-2 text-sm font-bold text-black dark:text-white">
          <span className="w-44">{t[r.semester]} {r.year} ({r.total})</span>
          {SEMESTER_MONTHS[r.semester].map((m) => {
            const n = r.months[String(m)] ?? 0;
            const shade = n === 0 ? 'bg-transparent' : n < 3 ? 'bg-green-200 text-black' : n < 6 ? 'bg-green-500 text-black' : 'bg-green-800 text-white';
            return <span key={m} className={`w-16 rounded-lg border-2 border-black py-1 text-center dark:border-white ${shade}`}>{month(m)} {n}</span>;
          })}
        </div>
      ))}
    </EditorCard>
  );
}
