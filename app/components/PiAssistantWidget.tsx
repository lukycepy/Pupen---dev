'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, Send, Sparkles, X } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { supabase } from '@/lib/supabase';

type Source = { n: number; type: string; title: string; url: string; snippet: string };
type Turn = { role: 'user' | 'pi'; text: string; sources?: Source[]; mode?: string };

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Pupen Inteligence (PI): diskrétní plovoucí tlačítko + panel. Zobrazí se jen se zapnutým modulem `ai_assistant`. */
export default function PiAssistantWidget({ lang }: { lang: string }) {
  const t = useDictionary().pi;
  const locale = lang === 'en' ? 'en' : 'cs';
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    authHeaders()
      .then((headers) => fetch('/api/pi/status', { headers, cache: 'no-store' }))
      .then((r) => r.json())
      .then((j) => alive && setEnabled(j?.enabled === true))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns.length, busy]);

  if (!enabled) return null;

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    const question = q.trim().slice(0, 500);
    if (question.length < 2 || busy) return;
    setTurns((p) => [...p, { role: 'user', text: question }]);
    setQ('');
    setBusy(true);
    try {
      const r = await fetch('/api/pi/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeaders()) }, body: JSON.stringify({ q: question, lang: locale }) });
      const j = await r.json().catch(() => ({}));
      const text = r.status === 429 ? t.rateLimited : !r.ok ? t.error : String(j.answer || '');
      setTurns((p) => [...p, { role: 'pi', text, sources: Array.isArray(j.sources) ? j.sources : [], mode: j.mode }]);
    } catch {
      setTurns((p) => [...p, { role: 'pi', text: t.error }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed bottom-24 right-4 sm:bottom-28 sm:right-6 z-[95] print:hidden">
      {open ? (
        <div role="dialog" aria-label={t.title} className="mb-3 w-[min(92vw,380px)] h-[min(70vh,540px)] flex flex-col rounded-3xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 shadow-2xl overflow-hidden">
          <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-stone-100 dark:border-stone-800">
            <div>
              <div className="flex items-center gap-2 font-black text-stone-900 dark:text-white"><Sparkles size={16} className="text-green-600" /> {t.title}</div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400">{t.subtitle}</div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label={t.close} className="rounded-xl p-2 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"><X size={16} /></button>
          </header>
          <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-sm" aria-live="polite">
            {!turns.length ? <p className="text-stone-500 dark:text-stone-400">{t.intro}</p> : null}
            {turns.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'flex justify-end' : ''}>
                <div className={`max-w-[90%] rounded-2xl px-3 py-2 ${m.role === 'user' ? 'bg-green-700 text-white' : 'bg-stone-100 dark:bg-stone-800 text-stone-900 dark:text-stone-100'}`}>
                  <div className="whitespace-pre-wrap break-words">{m.text}</div>
                  {m.sources?.length ? (
                    <ul className="mt-2 space-y-1 border-t border-stone-200 dark:border-stone-700 pt-2">
                      {m.sources.map((s) => (
                        <li key={s.n} className="text-xs">
                          <Link href={s.url} className="font-bold text-green-700 dark:text-green-400 hover:underline">[{s.n}] {s.title}</Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {m.mode === 'fallback' ? <div className="mt-1 text-[10px] text-stone-500 dark:text-stone-400">{t.fallbackNote}</div> : null}
                </div>
              </div>
            ))}
            {busy ? <div className="flex items-center gap-2 text-stone-500"><Loader2 size={14} className="animate-spin" /> {t.thinking}</div> : null}
          </div>
          <form onSubmit={ask} className="flex gap-2 border-t border-stone-100 dark:border-stone-800 p-3">
            <label className="flex-1">
              <span className="sr-only">{t.placeholder}</span>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                maxLength={500}
                placeholder={t.placeholder}
                className="w-full rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 px-3 py-2.5 text-sm placeholder:text-stone-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500"
              />
            </label>
            <button type="submit" disabled={busy || q.trim().length < 2} aria-label={t.send} className="rounded-2xl bg-green-700 text-white px-3 disabled:opacity-50"><Send size={16} /></button>
          </form>
          <p className="px-4 pb-3 text-[10px] text-stone-500 dark:text-stone-400">{t.disclaimer}</p>
        </div>
      ) : null}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex items-center gap-2 rounded-full border border-stone-200 dark:border-stone-700 bg-white/90 dark:bg-stone-900/90 backdrop-blur px-4 py-2.5 text-xs font-black text-stone-800 dark:text-stone-100 shadow-lg hover:border-green-600 transition"
        >
          <Sparkles size={14} className="text-green-600" /> {t.button}
        </button>
      </div>
    </div>
  );
}
