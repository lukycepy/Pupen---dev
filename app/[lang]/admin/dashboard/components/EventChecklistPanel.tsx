'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLang } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';

type Task = { id: string; title: string; assignee: string | null; due_date: string | null; done: boolean };
type Tpl = { id: string; name: string };

const input = 'rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm';
const btn = 'inline-flex items-center rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-50';

/** Checklist přípravy akce v detailu akce: načtení šablony jedním klikem, odškrtávání, % připravenosti. */
export default function EventChecklistPanel({ eventId, readOnly }: { eventId: string; readOnly?: boolean }) {
  const tx = (cs: string, e: string) => (useLang() === 'en' ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [tpl, setTpl] = useState('');
  const [draft, setDraft] = useState({ title: '', assignee: '', due_date: '' });
  const key = ['admin_event_checklist', eventId];
  const q = useQuery({ queryKey: key, queryFn: () => authJson<{ tasks: Task[]; templates: Tpl[] }>(`/api/admin/event-checklists?event=${eventId}`) });
  const tasks = q.data?.tasks || [];
  const pct = tasks.length ? Math.round((tasks.filter((t) => t.done).length / tasks.length) * 100) : 0;
  const call = async (payload: Record<string, unknown>) => {
    try {
      await authJson('/api/admin/event-checklists', { method: 'POST', json: { event_id: eventId, ...payload } });
      await qc.invalidateQueries({ queryKey: key });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    }
  };
  return (
    <section className="mt-6 space-y-3 rounded-2xl border border-stone-200 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-xs font-black uppercase tracking-widest">{tx('Příprava akce', 'Event preparation')}</h3>
        <span className="text-xs font-bold text-stone-500">{pct} %</span>
        <div className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-stone-100"><div className="h-full bg-green-500" style={{ width: `${pct}%` }} /></div>
      </div>
      {!readOnly ? (
        <div className="flex flex-wrap gap-2">
          <select className={input} value={tpl} onChange={(e) => setTpl(e.target.value)}><option value="">{tx('— šablona —', '— template —')}</option>{(q.data?.templates || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <button type="button" className={btn} disabled={!tpl} onClick={() => void call({ action: 'load_template', template_id: tpl })}>{tx('Načíst šablonu', 'Load template')}</button>
        </div>
      ) : null}
      <ul className="space-y-1">
        {tasks.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-2 text-sm">
            <input type="checkbox" checked={t.done} disabled={readOnly} onChange={(e) => void call({ action: 'toggle', id: t.id, done: e.target.checked })} />
            <span className={t.done ? 'line-through text-stone-400' : 'font-bold'}>{t.title}</span>
            <span className="text-xs text-stone-500">{[t.assignee, t.due_date].filter(Boolean).join(' · ')}</span>
            {!readOnly ? <button type="button" className="ml-auto text-stone-400 hover:text-red-600" onClick={() => void call({ action: 'delete', id: t.id })}>×</button> : null}
          </li>
        ))}
      </ul>
      {!readOnly ? (
        <div className="flex flex-wrap gap-2">
          <input className={input} placeholder={tx('Úkol', 'Task')} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <input className={input} placeholder={tx('Řešitel', 'Assignee')} value={draft.assignee} onChange={(e) => setDraft({ ...draft, assignee: e.target.value })} />
          <input type="date" className={input} value={draft.due_date} onChange={(e) => setDraft({ ...draft, due_date: e.target.value })} />
          <button type="button" className={btn} disabled={!draft.title.trim()} onClick={async () => { await call({ action: 'add', ...draft }); setDraft({ title: '', assignee: '', due_date: '' }); }}>{tx('Přidat', 'Add')}</button>
        </div>
      ) : null}
    </section>
  );
}
