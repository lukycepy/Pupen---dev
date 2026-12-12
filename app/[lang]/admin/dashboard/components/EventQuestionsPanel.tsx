'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pin, ThumbsUp } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';

type Q = { id: string; question_text: string; author_name: string | null; upvotes: number; status: 'pending' | 'approved' | 'answered' | 'hidden'; is_pinned: boolean; created_at: string };
type Data = { enabled: boolean; questions: Q[] };

const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const FILTERS = ['pending', 'approved', 'answered', 'hidden'] as const;

/** Moderace živých dotazů z publika (schválit, připnout na plátno, zodpovězeno, skrýt). */
export default function EventQuestionsPanel({ lang, eventId, readOnly }: { lang: string; eventId: string; readOnly?: boolean }) {
  const tx = (cs: string, e: string) => (lang === 'en' ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('pending');
  const [busy, setBusy] = useState(false);
  const key = ['admin_event_questions', eventId];
  const q = useQuery({ queryKey: key, queryFn: () => authJson<Data>(`/api/admin/event-questions?event=${eventId}`), refetchInterval: 8000 });
  const d = q.data;
  const call = async (json: Record<string, unknown>) => {
    setBusy(true);
    try {
      await authJson('/api/admin/event-questions', { method: 'POST', json });
      await qc.invalidateQueries({ queryKey: key });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };
  const label: Record<string, string> = { pending: tx('Ke schválení', 'Pending'), approved: tx('Schválené', 'Approved'), answered: tx('Zodpovězené', 'Answered'), hidden: tx('Skryté', 'Hidden') };
  const rows = (d?.questions || []).filter((x) => x.status === filter);
  const count = (s: string) => (d?.questions || []).filter((x) => x.status === s).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button key={f} type="button" className={`${btn} ${filter === f ? '!bg-stone-900 !text-white' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>{label[f]} ({count(f)})</button>
          ))}
        </div>
        <span className="flex gap-2">
          {!readOnly && d ? <button className={btn} disabled={busy} onClick={() => call({ action: 'toggle', event_id: eventId, enabled: !d.enabled })}>{d.enabled ? tx('Vypnout dotazy', 'Disable questions') : tx('Zapnout dotazy', 'Enable questions')}</button> : null}
          <a className={btn} href={`/${lang}/akce/${eventId}/dotazy`} target="_blank" rel="noopener noreferrer">{tx('Pro publikum', 'Audience view')}</a>
          <a className={btn} href={`/${lang}/akce/${eventId}/dotazy/projekce`} target="_blank" rel="noopener noreferrer">{tx('Na plátno', 'Projector')}</a>
        </span>
      </div>
      <ul className="divide-y divide-stone-100 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="py-2 flex items-start justify-between gap-3 flex-wrap">
            <span className="min-w-0 flex-1">
              {r.is_pinned ? <Pin size={12} className="inline mr-1 text-green-600" aria-label={tx('Na plátně', 'On screen')} /> : null}
              <b>{r.question_text}</b>
              <span className="block text-xs text-stone-500">{r.author_name || tx('Anonym', 'Anonymous')} · <ThumbsUp size={10} className="inline" /> {r.upvotes} · {new Date(r.created_at).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}</span>
            </span>
            {!readOnly ? (
              <span className="flex flex-wrap gap-1">
                {r.status !== 'approved' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'moderate', id: r.id, status: 'approved' })}>{tx('Schválit', 'Approve')}</button> : null}
                {r.status === 'approved' || r.status === 'pending' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'moderate', id: r.id, is_pinned: !r.is_pinned })}>{r.is_pinned ? tx('Odepnout', 'Unpin') : tx('Na plátno', 'Pin')}</button> : null}
                {r.status !== 'answered' && r.status !== 'pending' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'moderate', id: r.id, status: 'answered' })}>{tx('Zodpovězeno', 'Answered')}</button> : null}
                {r.status !== 'hidden' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'moderate', id: r.id, status: 'hidden' })}>{tx('Skrýt', 'Hide')}</button> : null}
              </span>
            ) : null}
          </li>
        ))}
        {!rows.length ? <li className="py-2 text-stone-500">{tx('Žádné dotazy.', 'No questions.')}</li> : null}
      </ul>
    </div>
  );
}
