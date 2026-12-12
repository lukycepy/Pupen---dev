'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Target } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminPanel from './ui/AdminPanel';

type Ch = { id: string; title_cs: string; title_en: string | null; description_cs: string | null; description_en: string | null; semester: string; reward_points: number; target_count: number; due_date: string | null; auto_approve: boolean; is_active: boolean; sort_order: number; approved: number; pending: number };
type Pending = { id: string; challenge_id: string; user_name: string; note: string | null; proof_url: string | null; created_at: string };

const input = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';

function semesterNow() {
  const d = new Date();
  const m = d.getMonth() + 1;
  const y = d.getFullYear();
  return m >= 9 ? `ZS ${y}/${y + 1}` : m === 1 ? `ZS ${y - 1}/${y}` : `LS ${y - 1}/${y}`;
}
const empty = () => ({ id: '', title_cs: '', title_en: '', description_cs: '', description_en: '', semester: semesterNow(), reward_points: 20, target_count: 1, due_date: '', auto_approve: false, is_active: true, sort_order: 0 });

/** CRUD semestrálních výzev a schvalování splnění (součást sekce Pupen body). */
export default function ChallengesAdminPanel({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const tx = (cs: string, e: string) => (lang === 'en' ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_challenges'], queryFn: () => authJson<{ challenges: Ch[]; pending: Pending[] }>('/api/admin/challenges') });
  const [draft, setDraft] = useState<ReturnType<typeof empty> | null>(null);
  const [busy, setBusy] = useState(false);
  const titles = new Map((q.data?.challenges || []).map((c) => [c.id, c.title_cs]));

  const call = async (json: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    try {
      const r = await authJson<{ awarded?: boolean }>('/api/admin/challenges', { method: 'POST', json });
      await qc.invalidateQueries({ queryKey: ['admin_challenges'] });
      if (r.awarded) await qc.invalidateQueries({ queryKey: ['admin_gamification'] });
      if (ok) showToast(r.awarded ? `${ok} ${tx('Body připsány.', 'Points awarded.')}` : ok, 'success');
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminPanel className="p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-black flex items-center gap-2"><Target size={16} /> {tx('Semestrální výzvy', 'Semester challenges')}</h3>
        {!readOnly ? <button className={btn} onClick={() => setDraft(empty())}><Plus size={12} /> {tx('Nová výzva', 'New challenge')}</button> : null}
      </div>

      {(q.data?.pending || []).length ? (
        <div className="space-y-2">
          <p className="text-xs font-black uppercase tracking-widest text-stone-500">{tx('Splnění ke schválení', 'Completions to approve')}</p>
          <ul className="divide-y divide-stone-100 text-sm">
            {(q.data?.pending || []).map((p) => (
              <li key={p.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0"><b>{p.user_name}</b> · {titles.get(p.challenge_id) || '—'}
                  <span className="block text-xs text-stone-500">{p.note}{p.proof_url ? <> · <a className="underline" href={p.proof_url} target="_blank" rel="noopener noreferrer nofollow">{tx('důkaz', 'proof')}</a></> : null}</span>
                </span>
                {!readOnly ? (
                  <span className="flex gap-2">
                    <button className={btn} disabled={busy} onClick={() => call({ action: 'completion_decide', id: p.id, status: 'approved' }, tx('Schváleno.', 'Approved.'))}>{tx('Schválit', 'Approve')}</button>
                    <button className={btn} disabled={busy} onClick={() => call({ action: 'completion_decide', id: p.id, status: 'rejected' })}>{tx('Zamítnout', 'Reject')}</button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ul className="divide-y divide-stone-100 text-sm">
        {(q.data?.challenges || []).map((c) => (
          <li key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
            <span className={`min-w-0 ${c.is_active ? '' : 'opacity-50'}`}>
              <b>{c.title_cs}</b> · {c.semester} · +{c.reward_points} · {tx('cíl', 'target')} {c.target_count}{c.auto_approve ? ` · ${tx('auto', 'auto')}` : ''}
              <span className="block text-xs text-stone-500">{tx('schváleno', 'approved')} {c.approved} · {tx('čeká', 'pending')} {c.pending}{c.due_date ? ` · ${tx('do', 'until')} ${c.due_date}` : ''}</span>
            </span>
            {!readOnly ? (
              <span className="flex gap-2">
                <button className={btn} onClick={() => setDraft({ ...c, title_en: c.title_en || '', description_cs: c.description_cs || '', description_en: c.description_en || '', due_date: c.due_date || '' })}>{tx('Upravit', 'Edit')}</button>
                <button className={btn} disabled={busy} onClick={() => { if (window.confirm(tx('Smazat výzvu včetně splnění? Připsané body zůstanou.', 'Delete the challenge and its completions? Awarded points stay.'))) call({ action: 'challenge_delete', id: c.id }); }}>{tx('Smazat', 'Delete')}</button>
              </span>
            ) : null}
          </li>
        ))}
        {!q.data?.challenges?.length && !q.isLoading ? <li className="py-2 text-stone-500">{tx('Zatím žádné výzvy.', 'No challenges yet.')}</li> : null}
      </ul>

      {draft && !readOnly ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 border-t border-stone-100 pt-4">
          <input className={input} placeholder="Název CS" value={draft.title_cs} onChange={(e) => setDraft({ ...draft, title_cs: e.target.value })} />
          <input className={input} placeholder="Title EN" value={draft.title_en} onChange={(e) => setDraft({ ...draft, title_en: e.target.value })} />
          <textarea className={input} rows={2} placeholder="Popis CS" value={draft.description_cs} onChange={(e) => setDraft({ ...draft, description_cs: e.target.value })} />
          <textarea className={input} rows={2} placeholder="Description EN" value={draft.description_en} onChange={(e) => setDraft({ ...draft, description_en: e.target.value })} />
          <label className="text-xs font-bold text-stone-500">{tx('Semestr (ZS/LS RRRR/RRRR)', 'Semester (ZS/LS YYYY/YYYY)')}<input className={input} value={draft.semester} onChange={(e) => setDraft({ ...draft, semester: e.target.value })} /></label>
          <label className="text-xs font-bold text-stone-500">{tx('Termín do', 'Due date')}<input className={input} type="date" value={draft.due_date} onChange={(e) => setDraft({ ...draft, due_date: e.target.value })} /></label>
          <label className="text-xs font-bold text-stone-500">{tx('Bodová odměna', 'Reward points')}<input className={input} type="number" min={0} value={draft.reward_points} onChange={(e) => setDraft({ ...draft, reward_points: Number(e.target.value) })} /></label>
          <label className="text-xs font-bold text-stone-500">{tx('Cílový počet splnění', 'Target count')}<input className={input} type="number" min={1} max={100} value={draft.target_count} onChange={(e) => setDraft({ ...draft, target_count: Number(e.target.value) })} /></label>
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.auto_approve} onChange={(e) => setDraft({ ...draft, auto_approve: e.target.checked })} /> {tx('Schvalovat automaticky', 'Auto-approve')}</label>
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.is_active} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })} /> {tx('Aktivní', 'Active')}</label>
          <span className="flex gap-2 md:col-span-2">
            <button className={btn} disabled={busy || !draft.title_cs.trim()} onClick={async () => { if (await call({ action: 'challenge_save', ...draft, id: draft.id || undefined }, tx('Uloženo.', 'Saved.'))) setDraft(null); }}>{tx('Uložit', 'Save')}</button>
            <button className={btn} onClick={() => setDraft(null)}>{tx('Zrušit', 'Cancel')}</button>
          </span>
        </div>
      ) : null}
    </AdminPanel>
  );
}
