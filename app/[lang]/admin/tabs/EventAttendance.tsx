'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import type { EventAttendance, NoShowPerson } from '@/lib/attendance';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';

type Response = { min: number; events: EventAttendance[]; noShows: NoShowPerson[] };

/** Docházka po akcích a evidence opakovaných no-show (EVT-032, EVT-033). Jen zobrazení, žádné automatické blokace. */
export default function EventAttendancePanel() {
  const t = useDictionary().admin.eventAttendance;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const [min, setMin] = useState(3);
  const query = useQuery({ queryKey: ['admin', 'event-attendance', min], queryFn: () => authFetch<Response>(`/api/admin/events/attendance?min=${min}`) });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { events, noShows } = query.data;
  if (!events.length) return null;
  const totalReg = events.reduce((a, e) => a + e.registered, 0);
  const totalAtt = events.reduce((a, e) => a + e.attended, 0);

  return (
    <EditorCard title={t.title} hint={t.hint}>
      <p className="text-sm font-bold text-black dark:text-white">{fmt(t.summary, { attended: totalAtt, registered: totalReg, rate: totalReg ? Math.round((totalAtt / totalReg) * 100) : 0 })}</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[30rem] text-left text-sm">
          <thead>
            <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:border-white dark:text-stone-300">
              <th scope="col" className="py-2 pr-4">{t.colEvent}</th>
              <th scope="col" className="py-2 pr-4">{t.colRegistered}</th>
              <th scope="col" className="py-2 pr-4">{t.colAttended}</th>
              <th scope="col" className="py-2">{t.colRate}</th>
            </tr>
          </thead>
          <tbody>
            {events.slice(0, 15).map((e) => (
              <tr key={e.event.id} className="border-b border-stone-200 last:border-0 dark:border-stone-800">
                <td className="py-2 pr-4 font-bold text-black dark:text-white">
                  {lang === 'en' && e.event.title_en ? e.event.title_en : e.event.title_cs}
                  <span className="block text-xs font-medium text-stone-500 dark:text-stone-400">{formatDateTime(e.event.starts_at, lang)}</span>
                </td>
                <td className="py-2 pr-4 tabular-nums">{e.registered}</td>
                <td className="py-2 pr-4 tabular-nums">{e.attended}</td>
                <td className="py-2 tabular-nums">{e.rate} %</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="mt-6 text-sm font-extrabold text-black dark:text-white">{t.noShowTitle}</h3>
      <p className="mt-1 text-xs font-medium text-stone-600 dark:text-stone-300">{t.noShowHint}</p>
      <label className="mt-3 inline-flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-stone-700 dark:text-stone-300">
        {t.noShowMin}
        <select value={min} onChange={(e) => setMin(Number(e.target.value))} className="rounded-xl border-2 border-black bg-white px-2 py-1 text-sm font-bold text-black dark:border-white dark:bg-stone-950 dark:text-white">
          {[1, 2, 3, 5, 10].map((n) => (
            <option key={n} value={n}>
              {n}×
            </option>
          ))}
        </select>
      </label>
      {noShows.length === 0 ? (
        <p className="mt-3 text-sm font-medium text-stone-500 dark:text-stone-400">{t.noShowEmpty}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {noShows.map((p) => (
            <li key={p.email} className="rounded-xl border-2 border-black p-3 text-sm dark:border-white">
              <p className="font-extrabold text-black dark:text-white">
                {p.name} <span className="font-medium text-stone-600 dark:text-stone-300">({p.email})</span>
              </p>
              <p className="text-xs font-medium text-stone-600 dark:text-stone-300">
                {fmt(t.noShowLine, { noShows: p.noShows, attended: p.attended })} · {p.events.slice(0, 5).join(', ')}
              </p>
            </li>
          ))}
        </ul>
      )}
    </EditorCard>
  );
}
