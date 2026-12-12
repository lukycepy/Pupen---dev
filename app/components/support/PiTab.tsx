'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Send } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { supabase } from '@/lib/supabase';

type Source = { n: number; type: string; title: string; url: string; snippet: string };
type Turn = { role: 'user' | 'pi'; text: string; sources?: Source[]; mode?: string; failed?: boolean };

export async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Záložka Pupen Inteligence: konverzace s krátkou historií a rychlými dotazy. */
export default function PiTab({ lang, hidden }: { lang: 'cs' | 'en'; hidden: boolean }) {
  const t = useDictionary().pi;
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns.length, busy, hidden]);

  const ask = async (input: string) => {
    const question = input.trim().slice(0, 500);
    if (question.length < 2 || busy) return;
    const history = turns.filter((m) => !m.failed).slice(-6).map(({ role, text }) => ({ role, text }));
    setTurns((p) => [...p, { role: 'user', text: question }]);
    setQ('');
    setBusy(true);
    try {
      const r = await fetch('/api/pi/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeaders()) }, body: JSON.stringify({ q: question, lang, history }) });
      const j = await r.json().catch(() => ({}));
      const text = r.status === 429 ? t.rateLimited : !r.ok ? t.error : String(j.answer || '');
      setTurns((p) => [...p, { role: 'pi', text, sources: Array.isArray(j.sources) ? j.sources : [], mode: j.mode, failed: !r.ok }]);
    } catch {
      setTurns((p) => [...p, { role: 'pi', text: t.error, failed: true }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="tabpanel" hidden={hidden} className="flex min-h-0 flex-1 flex-col">
      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm" aria-live="polite">
        <div className="max-w-[90%] rounded-2xl bg-stone-100 px-3 py-2 text-stone-900 dark:bg-stone-800 dark:text-stone-100">{t.intro}</div>
        {!turns.length ? (
          <div className="flex flex-col items-start gap-2">
            {t.quickQuestions.map((question) => (
              <button
                key={question}
                type="button"
                onClick={() => ask(question)}
                className="rounded-2xl border border-green-700/40 px-3 py-2 text-left text-xs font-bold text-green-800 hover:bg-green-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-600 dark:border-green-500/40 dark:text-green-300 dark:hover:bg-stone-800"
              >
                {question}
              </button>
            ))}
          </div>
        ) : null}
        {turns.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : ''}>
            <div className={`max-w-[90%] rounded-2xl px-3 py-2 ${m.role === 'user' ? 'bg-green-700 text-white' : 'bg-stone-100 text-stone-900 dark:bg-stone-800 dark:text-stone-100'}`}>
              <div className="whitespace-pre-wrap break-words">{m.text}</div>
              {m.sources?.length ? (
                <ul className="mt-2 space-y-1 border-t border-stone-200 pt-2 dark:border-stone-700">
                  {m.sources.map((s) => (
                    <li key={s.n} className="text-xs">
                      <Link href={s.url} className="font-bold text-green-700 hover:underline dark:text-green-400">[{s.n}] {s.title}</Link>
                    </li>
                  ))}
                </ul>
              ) : null}
              {m.mode === 'fallback' ? <div className="mt-1 text-[10px] text-stone-500 dark:text-stone-400">{t.fallbackNote}</div> : null}
            </div>
          </div>
        ))}
        {busy ? (
          <div role="status" className="flex items-center gap-2 text-stone-500 dark:text-stone-400">
            <span className="flex gap-1" aria-hidden="true">
              {[0, 150, 300].map((delay) => (
                <span key={delay} className="h-1.5 w-1.5 animate-bounce rounded-full bg-green-600" style={{ animationDelay: `${delay}ms` }} />
              ))}
            </span>
            {t.thinking}
          </div>
        ) : null}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
        className="flex gap-2 border-t border-stone-100 p-3 dark:border-stone-800"
      >
        <label className="flex-1">
          <span className="sr-only">{t.placeholder}</span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={500}
            placeholder={t.placeholder}
            className="w-full rounded-2xl border border-stone-200 bg-white px-3 py-2.5 text-base text-stone-900 placeholder:text-stone-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 sm:text-sm dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
          />
        </label>
        <button type="submit" disabled={busy || q.trim().length < 2} aria-label={t.send} className="rounded-2xl bg-green-700 px-3 text-white disabled:opacity-50">
          <Send size={16} aria-hidden="true" />
        </button>
      </form>
      <p className="px-4 pb-3 text-[10px] text-stone-500 dark:text-stone-400">{t.disclaimer}</p>
    </div>
  );
}
