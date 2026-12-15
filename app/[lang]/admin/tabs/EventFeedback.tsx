'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { EditorCard } from './editor';
import { LoadError, Loading, formatDateTime } from './shared';
import { useLang } from '@/app/context/DictionaryContext';

type Feedback = { count: number; average: number | null; recommend: number | null; comments: { rating: number; comment: string; created_at: string }[] };

/** Výsledky dotazníku po akci (EVT-031), anonymně. */
export default function FeedbackSection({ eventId }: { eventId: string }) {
  const t = useDictionary().admin.eventFeedback;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const query = useQuery({ queryKey: ['admin', 'event-feedback', eventId], queryFn: () => authFetch<Feedback>(`/api/admin/events/${eventId}/feedback`) });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const f = query.data;
  if (f.count === 0) return null;
  return (
    <EditorCard title={t.title} hint={t.hint}>
      <div className="grid grid-cols-3 gap-3">
        {[[t.count, String(f.count)], [t.average, f.average === null ? '–' : `${f.average} / 5`], [t.recommend, f.recommend === null ? '–' : `${f.recommend} %`]].map(([label, value]) => (
          <div key={label} className="rounded-2xl border-2 border-black p-4 dark:border-white">
            <p className="text-[11px] font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">{label}</p>
            <p className="mt-1 text-2xl font-extrabold text-black dark:text-white">{value}</p>
          </div>
        ))}
      </div>
      {f.comments.length ? (
        <ul className="space-y-2">
          {f.comments.map((c, i) => (
            <li key={i} className="rounded-xl border-2 border-black p-3 text-sm dark:border-white">
              <p className="text-xs font-bold text-stone-600 dark:text-stone-400">{fmt(t.commentMeta, { rating: c.rating, date: formatDateTime(c.created_at, lang) })}</p>
              <p className="whitespace-pre-line text-black dark:text-white">{c.comment}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </EditorCard>
  );
}
