'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Mentor = { id: string; name: string; email: string; program: string; study_year: number; bio: string | null; contact: string | null; max_mentees: number; status: string; mentees: number; created_at: string };
type Req = { id: string; name: string; email: string; program: string; help_with: string | null; status: string; mentor_id: string | null; matched_at: string | null; created_at: string };

const btn = 'inline-flex items-center rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const input = 'bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const h3 = 'text-xs font-black uppercase tracking-widest';

/** Patroni pro prváky: schvalování patronů, párování a přehled kapacity. */
export default function MentoringTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const tx = (cs: string, e: string) => (lang === 'en' ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [reqFilter, setReqFilter] = useState<'pending' | 'matched' | 'closed'>('pending');
  const q = useQuery({ queryKey: ['admin_mentoring'], queryFn: () => authJson<{ mentors: Mentor[]; requests: Req[] }>('/api/admin/mentoring') });
  const mentors = useMemo(() => q.data?.mentors || [], [q.data]);
  const requests = q.data?.requests || [];
  const approved = mentors.filter((m) => m.status === 'approved');
  const cap = { total: approved.reduce((s, m) => s + m.max_mentees, 0), used: approved.reduce((s, m) => s + m.mentees, 0) };
  const byId = useMemo(() => new Map(mentors.map((m) => [m.id, m])), [mentors]);
  const statusLabel: Record<string, string> = { pending: tx('Čeká', 'Pending'), approved: tx('Schválen', 'Approved'), paused: tx('Pozastaven', 'Paused'), rejected: tx('Zamítnut', 'Rejected'), matched: tx('Spárováno', 'Matched'), closed: tx('Uzavřeno', 'Closed') };

  const call = async (json: Record<string, unknown>) => {
    setBusy(true);
    try {
      await authJson('/api/admin/mentoring', { method: 'POST', json });
      await qc.invalidateQueries({ queryKey: ['admin_mentoring'] });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };
  if (q.isLoading) return <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>;

  return (
    <div className="space-y-6">
      <AdminModuleHeader title={tx('Patroni pro prváky', 'Freshman mentors')} description={tx('Schvalování patronů, párování prváků a kapacita programu.', 'Approve mentors, match freshmen and track programme capacity.')}
        actions={<a className={btn} href={`/${lang}/patroni`} target="_blank" rel="noopener noreferrer">{tx('Veřejná stránka', 'Public page')}</a>} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          [tx('Schválení patroni', 'Approved mentors'), approved.length],
          [tx('Čekající patroni', 'Pending mentors'), mentors.filter((m) => m.status === 'pending').length],
          [tx('Obsazená kapacita', 'Capacity used'), `${cap.used}/${cap.total}`],
          [tx('Prváci bez patrona', 'Unmatched freshmen'), requests.filter((r) => r.status === 'pending').length],
        ].map(([l, v]) => (
          <AdminPanel key={String(l)} className="p-4"><p className="text-[10px] font-black uppercase tracking-widest text-stone-500">{l}</p><p className="text-2xl font-black">{v}</p></AdminPanel>
        ))}
      </div>

      <AdminPanel className="p-6 space-y-3">
        <h3 className={h3}>{tx('Patroni', 'Mentors')}</h3>
        <ul className="divide-y divide-stone-100 text-sm">
          {mentors.map((m) => (
            <li key={m.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                <b>{m.name}</b> · {m.program} · {m.study_year}. {tx('ročník', 'year')} · {statusLabel[m.status] || m.status}
                <span className="block text-xs text-stone-500">{m.email}{m.contact ? ` · ${m.contact}` : ''} · {tx('prváci', 'mentees')} {m.mentees}/{m.max_mentees}</span>
                {m.bio ? <span className="block text-xs text-stone-500">{m.bio}</span> : null}
              </span>
              {!readOnly ? (
                <span className="flex flex-wrap items-center gap-2">
                  {m.status !== 'approved' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'mentor_status', id: m.id, status: 'approved' })}>{tx('Schválit', 'Approve')}</button> : <button className={btn} disabled={busy} onClick={() => call({ action: 'mentor_status', id: m.id, status: 'paused' })}>{tx('Pozastavit', 'Pause')}</button>}
                  {m.status === 'pending' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'mentor_status', id: m.id, status: 'rejected' })}>{tx('Zamítnout', 'Reject')}</button> : null}
                  <input className={`${input} w-16`} type="number" min={1} max={20} defaultValue={m.max_mentees} aria-label={tx('Max. prváků', 'Max mentees')}
                    onBlur={(e) => { const n = Number(e.target.value); if (n !== m.max_mentees) call({ action: 'mentor_capacity', id: m.id, max_mentees: n }); }} />
                  <button className={btn} disabled={busy} onClick={() => { if (window.confirm(tx('Smazat patrona?', 'Delete mentor?'))) call({ action: 'mentor_delete', id: m.id }); }}>{tx('Smazat', 'Delete')}</button>
                </span>
              ) : null}
            </li>
          ))}
          {!mentors.length ? <li className="py-2 text-stone-500">{tx('Zatím žádné přihlášky patronů.', 'No mentor sign-ups yet.')}</li> : null}
        </ul>
      </AdminPanel>

      <AdminPanel className="p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={h3}>{tx('Žádosti prváků', 'Freshman requests')}</h3>
          <span className="flex gap-2">
            {(['pending', 'matched', 'closed'] as const).map((f) => <button key={f} className={`${btn} ${reqFilter === f ? '!bg-stone-900 !text-white' : ''}`} aria-pressed={reqFilter === f} onClick={() => setReqFilter(f)}>{statusLabel[f]} ({requests.filter((r) => r.status === f).length})</button>)}
          </span>
        </div>
        <ul className="divide-y divide-stone-100 text-sm">
          {requests.filter((r) => r.status === reqFilter).map((r) => {
            const mentor = r.mentor_id ? byId.get(r.mentor_id) : null;
            const options = approved.filter((m) => m.mentees < m.max_mentees).sort((a, b) => Number(b.program === r.program) - Number(a.program === r.program));
            return (
              <li key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <b>{r.name}</b> · {r.program} · <a className="underline" href={`mailto:${r.email}`}>{r.email}</a>
                  {r.help_with ? <span className="block text-xs text-stone-500">{r.help_with}</span> : null}
                  {mentor ? <span className="block text-xs text-green-700">{tx('Patron', 'Mentor')}: {mentor.name} ({mentor.email})</span> : null}
                </span>
                {!readOnly ? (
                  <span className="flex flex-wrap items-center gap-2">
                    {r.status === 'pending' ? (
                      <>
                        <select className={input} aria-label={tx('Patron', 'Mentor')} value={pick[r.id] || ''} onChange={(e) => setPick({ ...pick, [r.id]: e.target.value })}>
                          <option value="">{tx('— vyberte patrona —', '— select mentor —')}</option>
                          {options.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.program} ({m.mentees}/{m.max_mentees})</option>)}
                        </select>
                        <button className={btn} disabled={busy || !pick[r.id]} onClick={() => call({ action: 'match', id: r.id, mentor_id: pick[r.id] })}>{tx('Spárovat', 'Match')}</button>
                      </>
                    ) : null}
                    {r.status === 'matched' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'unmatch', id: r.id })}>{tx('Zrušit párování', 'Unmatch')}</button> : null}
                    {r.status !== 'closed' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'request_status', id: r.id, status: 'closed' })}>{tx('Uzavřít', 'Close')}</button> : <button className={btn} disabled={busy} onClick={() => call({ action: 'request_status', id: r.id, status: 'pending' })}>{tx('Znovu otevřít', 'Reopen')}</button>}
                    <button className={btn} disabled={busy} onClick={() => { if (window.confirm(tx('Smazat žádost?', 'Delete request?'))) call({ action: 'request_delete', id: r.id }); }}>{tx('Smazat', 'Delete')}</button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      </AdminPanel>
    </div>
  );
}
