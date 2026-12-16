'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, primaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';

type Data = { title: string; open: boolean; songs: boolean; questions: { id: string; body: string; status: string; votes: number }[] };

const deviceId = () => {
  const known = window.localStorage.getItem('pupen_device');
  if (known) return known;
  const id = crypto.randomUUID();
  window.localStorage.setItem('pupen_device', id);
  return id;
};

/** Živé Q&A (VOT-020): publikum píše dotazy, plátno ukazuje jen schválené a nezodpovězené. */
export default function QaRoom({ code }: { code: string }) {
  const t = useDictionary().boardPage.qa;
  const [screen, setScreen] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle');
  const query = useQuery({ queryKey: ['qa', code], queryFn: () => authFetch<Data>(`/api/board/qa/${code}`), refetchInterval: 5000, retry: false });
  if (query.isError) return <div className="mx-auto max-w-xl px-4 py-10"><Notice tone="error">{t.gone}</Notice></div>;
  if (!query.data) return null;
  const d = query.data;
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setState('busy');
    try {
      await authFetch(`/api/board/qa/${code}`, { method: 'POST', body: JSON.stringify({ body: new FormData(form).get('body') }) });
      form.reset();
      setState('sent');
    } catch {
      setState('error');
    }
  };
  return (
    <div className={`workspace mx-auto space-y-4 px-4 py-10 text-black dark:text-white ${screen ? 'max-w-5xl' : 'max-w-xl'}`}>
      <div className="flex items-center justify-between gap-3 border-b-2 border-black pb-4 dark:border-white">
        <h1 className="text-3xl font-extrabold tracking-tight">{d.title}</h1>
        <button type="button" aria-pressed={screen} className={smallButtonClass} onClick={() => setScreen(!screen)}>{t.screen}</button>
      </div>
      {!screen && d.open ? (
        <form onSubmit={submit} className="space-y-2">
          <textarea name="body" required minLength={3} maxLength={500} rows={3} aria-label={d.songs ? t.askSong : t.ask} placeholder={d.songs ? t.askSong : t.ask} className={inputClass} />
          {state === 'sent' ? <Notice tone="success">{t.sent}</Notice> : null}
          {state === 'error' ? <Notice tone="error">{t.error}</Notice> : null}
          <button type="submit" className={primaryButtonClass} disabled={state === 'busy'}>{t.send}</button>
        </form>
      ) : null}
      {!d.open ? <p className="text-sm font-bold">{t.closed}</p> : null}
      {d.questions.filter((q) => !screen || q.status === 'approved').map((q) => (
        <p key={q.id} className={`rounded-2xl border-2 border-black p-4 font-bold dark:border-white ${screen ? 'text-3xl' : 'text-base'} ${q.status === 'answered' ? 'opacity-70' : ''}`}>
          {q.body}
          {d.songs ? (
            <button type="button" disabled={screen || !d.open || q.status !== 'approved'} className={`${smallButtonClass} ml-3`} onClick={() => void authFetch(`/api/board/qa/${code}`, { method: 'POST', body: JSON.stringify({ vote: q.id, device: deviceId() }) }).then(() => query.refetch()).catch(() => setState('error'))}>
              ▲ {q.votes}
            </button>
          ) : null}
        </p>
      ))}
    </div>
  );
}
