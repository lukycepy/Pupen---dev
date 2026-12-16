'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, Trash2 } from 'lucide-react';
import { inputClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authFetch } from '@/lib/auth-fetch';
import { formatDate } from '@/lib/content';
import { COMMENT_MAX } from '@/lib/voting';

type Response = { writable: boolean; items: { id: string; body: string; created_at: string; author: string; can_delete: boolean }[] };

/** Diskuze pod hlasovacím bodem (VOT-025). */
export default function Discussion({ questionId }: { questionId: string }) {
  const t = useDictionary().votingPage.discussion;
  const lang = useLang();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const key = ['voting', 'comments', questionId];
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const id = React.useId();
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<Response>(`/api/voting/comments?question=${questionId}`), enabled: open, refetchInterval: 10_000 });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: key });
  const onError = () => showToast(t.error, 'error');
  const add = useMutation({
    mutationFn: () => authFetch('/api/voting/comments', { method: 'POST', body: JSON.stringify({ question_id: questionId, body: body.trim() }) }),
    onSuccess: () => {
      setBody('');
      refresh();
    },
    onError,
  });
  const remove = useMutation({ mutationFn: (commentId: string) => authFetch(`/api/voting/comments?id=${commentId}`, { method: 'DELETE' }), onSuccess: refresh, onError });

  return (
    <details className="rounded-2xl border-2 border-black p-4 dark:border-white" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">
        <MessageSquare size={14} aria-hidden="true" />
        {t.title}
      </summary>
      <div className="mt-3 space-y-3">
        {query.isError ? <p className="text-sm font-bold text-red-700 dark:text-red-400">{t.error}</p> : null}
        {query.data && !query.data.items.length ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.empty}</p> : null}
        <ul className="space-y-2">
          {query.data?.items.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                <p className="text-xs font-bold text-stone-500 dark:text-stone-400">
                  {c.author} · {formatDate(c.created_at, lang, { dateStyle: 'short', timeStyle: 'short' })}
                </p>
                <p className="whitespace-pre-line break-words font-medium text-black dark:text-white">{c.body}</p>
              </div>
              {c.can_delete ? (
                <button type="button" className={smallButtonClass} aria-label={t.delete} disabled={remove.isPending} onClick={() => remove.mutate(c.id)}>
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        {query.data?.writable ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (body.trim()) add.mutate();
            }}
            className="space-y-2"
          >
            <label htmlFor={id} className="sr-only">{t.placeholder}</label>
            <textarea id={id} rows={2} maxLength={COMMENT_MAX} placeholder={t.placeholder} value={body} onChange={(e) => setBody(e.target.value)} className={inputClass} />
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{t.signed}</p>
            <button type="submit" className={smallButtonClass} disabled={!body.trim() || add.isPending}>{t.send}</button>
          </form>
        ) : null}
      </div>
    </details>
  );
}
