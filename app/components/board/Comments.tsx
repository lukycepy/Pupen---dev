'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';

type Data = { enabled: boolean; comments: { id: string; body: string; author: string; created_at: string; mine: boolean }[] };

/** Komentáře pod článkem nebo akcí (VOT-019): jen pro přihlášené a jen když je správce zapne. */
export default function Comments({ target, id }: { target: 'article' | 'event'; id: string }) {
  const t = useDictionary().boardPage.comments;
  const lang = useLang();
  const { status } = useAuth();
  const client = useQueryClient();
  const [error, setError] = useState(false);
  const key = ['comments', target, id];
  const query = useQuery({ queryKey: key, queryFn: () => authFetch<Data>(`/api/board/comments?target=${target}&target_id=${id}`), enabled: status === 'authenticated', retry: false });
  if (!query.data?.enabled) return null;
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setError(false);
    try {
      await authFetch('/api/board/comments', { method: 'POST', body: JSON.stringify({ target, target_id: id, body: new FormData(form).get('body') }) });
      form.reset();
      void refresh();
    } catch {
      setError(true);
    }
  };
  return (
    <section className="space-y-3 text-black dark:text-white">
      <h2 className="text-2xl font-extrabold tracking-tight">{t.title}</h2>
      {query.data.comments.map((c) => (
        <article key={c.id} className="rounded-xl border-2 border-black p-3 dark:border-white">
          <p className="text-xs font-bold">{c.author || t.anonymous} · {new Date(c.created_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' })}</p>
          <p className="whitespace-pre-line text-sm">{c.body}</p>
          {c.mine ? <button type="button" className="text-xs font-bold underline" onClick={() => void authFetch(`/api/board/comments?id=${c.id}`, { method: 'DELETE' }).then(refresh)}>{t.delete}</button> : null}
        </article>
      ))}
      <form onSubmit={submit} className="space-y-2">
        <textarea name="body" required maxLength={2000} rows={3} aria-label={t.label} placeholder={t.label} className={inputClass} />
        {error ? <Notice tone="error">{t.error}</Notice> : null}
        <button type="submit" className={primaryButtonClass}>{t.send}</button>
      </form>
    </section>
  );
}
