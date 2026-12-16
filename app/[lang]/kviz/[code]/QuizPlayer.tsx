'use client';

import React, { useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import Notice from '@/app/components/ui/Notice';
import { inputClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';
import { fmt } from '@/lib/format';

type State = { title: string; current: number; total: number; finished: boolean; revealed: boolean; players: number; joined: string | null; question: { q: string; options: string[]; correct: number | null } | null; mine: number | null; top: { name: string; score: number }[] };

const noop = () => () => {};

/** Pub kvíz (VOT-022): hráč se připojí přezdívkou, otázky posouvá moderátor. */
export default function QuizPlayer({ code }: { code: string }) {
  const t = useDictionary().boardPage.quiz;
  const key = `pupen_quiz_${code}`;
  const stored = useSyncExternalStore(noop, () => window.localStorage.getItem(key), () => null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const token = fresh ?? stored;
  const query = useQuery({ queryKey: ['quiz', code, token], queryFn: () => authFetch<State>(`/api/board/quiz/${code}`, token ? { headers: { 'x-quiz-token': token } } : {}), refetchInterval: 2500, retry: false, placeholderData: (prev) => prev });
  if (query.isError && !query.data) return <div className="mx-auto max-w-xl px-4 py-10"><Notice tone="error">{t.gone}</Notice></div>;
  if (!query.data) return null;
  const d = query.data;
  const send = async (body: unknown) => {
    setError(false);
    try {
      const res = await authFetch<{ token?: string }>(`/api/board/quiz/${code}`, { method: 'POST', body: JSON.stringify(body) });
      if (res.token) {
        window.localStorage.setItem(key, res.token);
        setFresh(res.token);
      } else void query.refetch();
    } catch {
      setError(true);
    }
  };
  return (
    <div className="workspace mx-auto max-w-xl space-y-4 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-4 text-3xl font-extrabold tracking-tight dark:border-white">{d.title}</h1>
      <p className="text-sm font-bold">{fmt(t.players, { n: d.players })}{d.joined ? ` · ${d.joined}` : ''}</p>
      {error ? <Notice tone="error">{t.error}</Notice> : null}
      {!d.joined && !d.finished ? (
        <form onSubmit={(e) => { e.preventDefault(); void send({ name: new FormData(e.currentTarget).get('name') }); }} className="space-y-2">
          <input name="name" required maxLength={40} aria-label={t.nickname} placeholder={t.nickname} className={inputClass} />
          <button type="submit" className={primaryButtonClass}>{t.join}</button>
        </form>
      ) : null}
      {d.current < 0 ? <p className="font-bold">{t.waiting}</p> : null}
      {d.question ? (
        <section className="space-y-2">
          <p className="text-sm font-bold">{fmt(t.question, { n: d.current + 1, total: d.total })}</p>
          <h2 className="text-2xl font-extrabold">{d.question.q}</h2>
          {d.question.options.map((o, i) => (
            <button key={i} type="button" disabled={!d.joined || d.revealed || d.mine !== null} aria-pressed={d.mine === i} onClick={() => void send({ token, choice: i })}
              className={`block w-full rounded-xl border-2 p-3 text-left font-bold focus-visible:ring-2 focus-visible:ring-green-500 ${d.question?.correct === i ? 'border-green-600 bg-green-600 text-black' : 'border-black dark:border-white'} ${d.mine === i ? 'ring-2 ring-green-500' : ''}`}>
              {o}{d.question?.correct === i ? ' ✓' : ''}
            </button>
          ))}
        </section>
      ) : null}
      {d.finished ? <p className="text-xl font-extrabold">{t.finished}</p> : null}
      {d.top.length ? (
        <ol className="list-decimal space-y-1 pl-6 font-bold">
          {d.top.map((p) => <li key={p.name}>{p.name}: {p.score}</li>)}
        </ol>
      ) : null}
    </div>
  );
}
