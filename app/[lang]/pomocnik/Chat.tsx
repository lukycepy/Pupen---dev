'use client';

import Turnstile, { turnstileToken } from '@/app/components/site/Turnstile';
import React, { useState } from 'react';
import Link from 'next/link';
import Notice from '@/app/components/ui/Notice';
import { inputClass, primaryButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authFetch } from '@/lib/auth-fetch';

type Source = { title: string; url: string; text?: string };
type Turn = { question: string; answer: string; sources: Source[] };
type Reply = { kind: 'job' | 'excerpts' | 'unknown' | 'refused'; id?: string; excerpts?: Source[] };

export default function Chat() {
  const t = useDictionary().aiPage;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const ask = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const question = String(new FormData(form).get('q') ?? '').trim();
    setBusy(true);
    setError(false);
    try {
      const reply = await authFetch<Reply>('/api/ai/chat', { method: 'POST', body: JSON.stringify({ question, turnstile: turnstileToken(form) }) });
      let turn: Turn = { question, answer: reply.kind === 'unknown' ? t.unknown : reply.kind === 'refused' ? t.refused : t.excerpts, sources: reply.excerpts ?? [] };
      if (reply.kind === 'job') {
        for (let i = 0; i < 120; i++) {
          await new Promise((r) => setTimeout(r, 2500));
          const job = await authFetch<{ status: string; output: string; sources: Source[] }>(`/api/ai/chat?id=${reply.id}`);
          if (job.status === 'done') {
            turn = { question, answer: job.output, sources: job.sources };
            break;
          }
          if (job.status === 'error' || i === 119) throw new Error('ai');
        }
      }
      setTurns((list) => [...list, turn]);
      form.reset();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="workspace mx-auto max-w-2xl space-y-4 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      <Notice tone="info">{t.intro}</Notice>
      <div aria-live="polite" className="space-y-4">
        {turns.map((turn, i) => (
          <article key={i} className="space-y-2 rounded-2xl border-2 border-black p-4 dark:border-white">
            <p className="font-extrabold">{turn.question}</p>
            <p className="whitespace-pre-line text-sm">{turn.answer}</p>
            {turn.sources.length ? (
              <ol className="list-decimal space-y-1 pl-5 text-xs">
                {turn.sources.map((s, n) => (
                  <li key={n}>
                    {s.url ? <Link href={s.url} className="font-bold underline">{s.title}</Link> : <strong>{s.title}</strong>}
                    {s.text ? <span> — {s.text}</span> : null}
                  </li>
                ))}
              </ol>
            ) : null}
          </article>
        ))}
      </div>
      {busy ? <p role="status" className="text-sm font-bold">{t.thinking}</p> : null}
      {error ? <Notice tone="error">{t.error}</Notice> : null}
      <form onSubmit={ask} className="space-y-2">
        <input name="q" required minLength={3} maxLength={300} aria-label={t.ask} placeholder={t.ask} className={inputClass} />
        <Turnstile key={turns.length} />
        <button type="submit" className={primaryButtonClass} disabled={busy}>{t.send}</button>
      </form>
    </div>
  );
}
