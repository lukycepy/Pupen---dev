'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import Notice from '@/app/components/ui/Notice';
import { primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';
import { isStaleAccess, type AccessReviewRecord } from '@/lib/access-review';
import { useAdminErrorMessage } from '../useAdminErrorMessage';
import { LoadError, Loading, cardClass, formatDateTime } from './shared';

type Item = { id: string; email: string | null; name: string | null; role: string; is_active: boolean; modules: string[]; last_sign_in_at: string | null; days_since: number | null };
type Response = { review: AccessReviewRecord; due: boolean; items: Item[]; canConfirm: boolean };
const KEY = ['admin', 'access-review'] as const;

/** Semestrální revize oprávnění (SEC-038): „Mají tito lidé stále mít přístup?“ + potvrzení do audit logu. */
export default function AccessReview() {
  const dict = useDictionary();
  const t = dict.admin.accessReview;
  const lang = useLang();
  const errorMessage = useAdminErrorMessage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: () => authFetch<Response>('/api/admin/access-review') });
  const confirm = useMutation({
    mutationFn: () => authFetch('/api/admin/access-review', { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      showToast(t.confirmed, 'success');
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => showToast(errorMessage(e), 'error'),
  });

  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const { review, due, items, canConfirm } = query.data;

  return (
    <section className={cardClass} aria-labelledby="access-review-title">
      <h2 id="access-review-title" className="text-xl font-extrabold tracking-tight text-black dark:text-white">
        {t.title}
      </h2>
      <p className="mt-2 text-sm font-medium text-stone-600 dark:text-stone-300">{t.hint}</p>
      <div className="mt-4">
        {due ? <Notice tone="error">{review.at ? fmt(t.due, { date: formatDateTime(review.at, lang) }) : t.neverReviewed}</Notice> : <Notice tone="info">{fmt(t.ok, { date: formatDateTime(review.at ?? '', lang), count: review.reviewed })}</Notice>}
      </div>
      <ul className="mt-4 space-y-2">
        {items.map((p) => {
          const stale = isStaleAccess(p.days_since, p.is_active);
          return (
            <li key={p.id} className={`rounded-xl border-2 p-3 text-sm ${stale ? 'border-amber-600 dark:border-amber-400' : 'border-black dark:border-white'}`}>
              <p className="font-extrabold text-black dark:text-white">
                {p.name || p.email || p.id} <span className="text-xs font-bold uppercase tracking-[0.1em] text-stone-600 dark:text-stone-400">{dict.admin.roles[p.role as keyof typeof dict.admin.roles] ?? p.role}</span>
                {!p.is_active ? <span className="ml-2 text-xs font-bold text-red-700 dark:text-red-400">{t.inactive}</span> : null}
              </p>
              <p className="text-xs font-medium text-stone-600 dark:text-stone-300">
                {p.last_sign_in_at ? fmt(t.lastSignIn, { date: formatDateTime(p.last_sign_in_at, lang), days: p.days_since ?? 0 }) : t.neverSignedIn}
                {p.modules.length ? ` · ${t.modules}: ${p.modules.join(', ')}` : ''}
              </p>
            </li>
          );
        })}
      </ul>
      {canConfirm ? (
        <button type="button" className={`${primaryButtonClass} mt-5`} disabled={confirm.isPending} onClick={() => window.confirm(t.confirmPrompt) && confirm.mutate()}>
          <ShieldCheck size={16} aria-hidden="true" />
          {t.confirm}
        </button>
      ) : null}
    </section>
  );
}
