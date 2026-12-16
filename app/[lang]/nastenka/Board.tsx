'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, labelClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useAuth } from '@/app/context/AuthContext';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { ALL_KINDS, SUPPORTABLE, USER_KINDS, type BoardItem, type Kind } from '@/lib/board';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';

const card = 'space-y-2 rounded-2xl border-2 border-black p-4 dark:border-white';

export default function Board() {
  const t = useDictionary().boardPage;
  const lang = useLang();
  const { status } = useAuth();
  const client = useQueryClient();
  const [kind, setKind] = useState<Kind>('idea');
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'error' | 'duplicate'>('idle');
  const signedIn = status === 'authenticated';
  const query = useQuery({ queryKey: ['board', kind, signedIn], queryFn: () => authFetch<{ items: BoardItem[] }>(`/api/board?kind=${kind}`), enabled: status !== 'loading' });
  const refresh = () => client.invalidateQueries({ queryKey: ['board', kind] });
  const canPost = signedIn && (USER_KINDS as readonly Kind[]).includes(kind);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setState('busy');
    try {
      await authFetch('/api/board', { method: 'POST', body: JSON.stringify({ kind, title: f.get('title'), body: f.get('body'), contact: f.get('contact') ?? '', rating: kind === 'review' ? Number(f.get('rating')) : null }) });
      form.reset();
      setState('sent');
      void refresh();
    } catch (error) {
      setState((error as { status?: number }).status === 409 ? 'duplicate' : 'error');
    }
  };

  return (
    <div className="workspace mx-auto max-w-3xl space-y-6 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      <div className="flex flex-wrap gap-2">
        {ALL_KINDS.map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} className={`${smallButtonClass} ${kind === k ? 'ring-2 ring-green-500' : ''}`} onClick={() => { setKind(k); setState('idle'); }}>{t.kinds[k]}</button>
        ))}
      </div>
      {!signedIn ? <p className="text-sm font-medium"><Link href={`/${lang}/prihlaseni`} className="font-bold underline">{t.login}</Link></p> : null}
      {query.isError ? <Notice tone="error">{t.error}</Notice> : null}
      {query.data && !query.data.items.length ? <p className="text-sm font-bold">{t.empty}</p> : null}
      {query.data?.items.map((i) => (
        <article key={i.id} className={card}>
          <h2 className="text-lg font-extrabold">{i.title}</h2>
          {i.rating ? <p aria-label={fmt(t.rating, { n: i.rating })} className="text-green-700 dark:text-green-400">{'★'.repeat(i.rating)}{'☆'.repeat(5 - i.rating)}</p> : null}
          <p className="whitespace-pre-line text-sm">{i.body}</p>
          {i.contact ? <p className="text-sm font-bold">{t.contact}: {i.contact}</p> : null}
          {i.url.startsWith('https://') ? <a href={i.url} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-bold underline">{t.open}</a> : null}
          {i.status !== 'published' ? <p className="text-xs font-bold">{t.status[i.status as 'pending']}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            {SUPPORTABLE.includes(i.kind) && i.status === 'published' ? (
              <>
                <span className="text-sm font-extrabold">{fmt(i.kind === 'petition' ? t.signatures : t.votes, { n: i.support })}</span>
                {signedIn ? (
                  <button type="button" aria-pressed={i.supported} className={`${smallButtonClass} ${i.supported ? 'ring-2 ring-green-500' : ''}`} onClick={() => void authFetch('/api/board/support', { method: 'POST', body: JSON.stringify({ id: i.id, on: !i.supported }) }).then(refresh)}>
                    {i.kind === 'petition' ? (i.supported ? t.unsign : t.sign) : i.supported ? t.unvote : t.vote}
                  </button>
                ) : null}
              </>
            ) : null}
            {i.mine ? <button type="button" className={smallButtonClass} onClick={() => window.confirm(t.deleteConfirm) && void authFetch(`/api/board?id=${i.id}`, { method: 'DELETE' }).then(refresh)}>{t.delete}</button> : null}
          </div>
        </article>
      ))}
      {canPost ? (
        <form key={kind} onSubmit={submit} className={`${card} space-y-3`}>
          <h2 className="text-xl font-extrabold">{t.add}</h2>
          <label className={labelClass}>{kind === 'review' ? t.course : t.name}<input name="title" required minLength={3} maxLength={160} className={inputClass} /></label>
          {kind === 'review' ? (
            <label className={labelClass}>{t.stars}
              <select name="rating" required className={inputClass}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select>
            </label>
          ) : null}
          <label className={labelClass}>{t.body}<textarea name="body" rows={4} maxLength={4000} className={inputClass} /></label>
          {kind !== 'review' && !SUPPORTABLE.includes(kind) ? <label className={labelClass}>{t.contactLabel}<input name="contact" required maxLength={200} className={inputClass} /></label> : null}
          {kind === 'petition' ? <p className="text-xs">{t.petitionNote}</p> : null}
          {state === 'sent' ? <Notice tone="success">{t.sent}</Notice> : null}
          {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
          {state === 'duplicate' ? <Notice tone="error">{t.duplicate}</Notice> : null}
          <button type="submit" className={primaryButtonClass} disabled={state === 'busy'}>{t.send}</button>
        </form>
      ) : null}
    </div>
  );
}
