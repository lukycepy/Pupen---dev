'use client';

import React, { useState } from 'react';
import { Pin, ThumbsUp } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { getVoterId, useQuestions } from './useQuestions';

const card = 'rounded-2xl border-2 border-black p-4';
const inp = 'w-full rounded-xl border-2 border-black px-4 py-3 text-base font-bold outline-none focus:ring-2 focus:ring-green-500';
const btn = 'rounded-xl border-2 border-black bg-black px-5 py-3 text-sm font-black uppercase tracking-widest text-white active:scale-95 disabled:opacity-50';

export default function QuestionsClient({ eventId, lang }: { eventId: string; lang: 'cs' | 'en' }) {
  const t = useDictionary().audienceQuestions;
  const { data, load } = useQuestions(eventId, 5000);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingVote, setPendingVote] = useState<string | null>(null);

  if (!data) return <p className="text-sm text-stone-500" role="status">…</p>;
  if (!data.enabled) return <p className={`${card} font-bold`}>{t.disabled}</p>;
  const voted = new Set(data.voted);

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch('/api/events/questions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: eventId, action: 'ask', text, name }) });
      if (r.ok) {
        setText('');
        setMsg({ ok: true, text: t.sent });
      } else setMsg({ ok: false, text: r.status === 429 ? t.tooMany : t.error });
    } catch {
      setMsg({ ok: false, text: t.error });
    } finally {
      setBusy(false);
    }
  };
  const vote = async (id: string) => {
    setPendingVote(id);
    try {
      await fetch('/api/events/questions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: eventId, action: 'vote', question: id, voter: getVoterId() }) });
      await load();
    } finally {
      setPendingVote(null);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={ask} className={`${card} space-y-3`}>
        <label className="block text-xs font-black uppercase tracking-widest" htmlFor="q-text">{t.askLabel}</label>
        <textarea id="q-text" className={inp} rows={3} maxLength={500} required minLength={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={t.askPlaceholder} />
        <label className="block text-xs font-black uppercase tracking-widest" htmlFor="q-name">{t.nameLabel}</label>
        <input id="q-name" className={inp} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={t.namePlaceholder} autoComplete="nickname" />
        <button className={btn} disabled={busy || text.trim().length < 3}>{t.submit}</button>
        {msg ? <p role="status" className={`text-sm font-bold ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p> : null}
      </form>

      <ul className="space-y-3" aria-live="polite">
        {data.questions.map((q) => (
          <li key={q.id} className={`${card} flex items-start gap-3 ${q.status === 'answered' ? 'opacity-60' : ''}`}>
            <div className="min-w-0 flex-1">
              {q.is_pinned ? <span className="mb-1 inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-green-700"><Pin size={12} /> {t.onScreen}</span> : null}
              {q.status === 'answered' ? <span className="mb-1 block text-[10px] font-black uppercase tracking-widest text-stone-500">{t.answered}</span> : null}
              <p className="font-bold break-words">{q.question_text}</p>
              <p className="text-xs text-stone-500">{q.author_name || t.anonymous}</p>
            </div>
            <button type="button" onClick={() => vote(q.id)} disabled={q.status !== 'approved' || pendingVote === q.id} aria-pressed={voted.has(q.id)}
              aria-label={`${voted.has(q.id) ? t.upvoted : t.upvote} (${q.upvotes})`}
              className={`flex min-w-14 flex-col items-center rounded-xl border-2 border-black px-3 py-2 font-black disabled:opacity-50 ${voted.has(q.id) ? 'bg-green-600 text-white' : 'bg-white'}`}>
              <ThumbsUp size={16} aria-hidden="true" />
              <span>{q.upvotes}</span>
            </button>
          </li>
        ))}
        {!data.questions.length ? <li className="text-sm text-stone-500">{t.empty}</li> : null}
      </ul>
      <a href={`/${lang}/akce/${eventId}/dotazy/projekce`} className="inline-block text-xs font-black uppercase tracking-widest underline">{t.projector}</a>
    </div>
  );
}
