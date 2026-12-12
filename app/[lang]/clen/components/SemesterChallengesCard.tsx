'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Target, Users } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';

type Ch = { id: string; title_cs: string; title_en: string | null; description_cs: string | null; description_en: string | null; semester: string; reward_points: number; target_count: number; due_date: string | null; auto_approve: boolean; approved: number; pending: number; completed: boolean; open: boolean };

const card = 'bg-white dark:bg-stone-900 p-6 md:p-8 rounded-[3rem] border border-stone-100 dark:border-stone-800 shadow-sm';
const primary = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 transition disabled:opacity-50';
const field = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';

/** Semestrální výzvy s progress barem; po schválení se body připíšou do žebříčku. */
export default function SemesterChallengesCard({ lang }: { lang: string }) {
  const en = lang === 'en';
  const tx = (cs: string, e: string) => (en ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['member_challenges'], queryFn: () => authJson<{ semester: string; challenges: Ch[] }>('/api/member/challenges') });
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [proof, setProof] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (id: string) => {
    setBusy(true);
    try {
      const r = await authJson<{ status: string; awarded: boolean }>('/api/member/challenges', { method: 'POST', json: { challengeId: id, note, proof_url: proof } });
      showToast(r.awarded ? tx('Výzva splněna, body připsány!', 'Challenge completed, points added!') : r.status === 'approved' ? tx('Splnění zapsáno.', 'Completion recorded.') : tx('Odesláno ke schválení.', 'Sent for approval.'), 'success');
      setOpenId(null);
      setNote('');
      setProof('');
      await Promise.all([qc.invalidateQueries({ queryKey: ['member_challenges'] }), qc.invalidateQueries({ queryKey: ['member_rewards'] })]);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };
  const rows = q.data?.challenges || [];

  return (
    <div className={card}>
      <h3 className="text-lg font-black flex items-center gap-2 text-stone-900 dark:text-white"><Target size={18} /> {tx('Semestrální výzvy', 'Semester challenges')}</h3>
      <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">{tx('Splň výzvu a získej Pupen body do žebříčku.', 'Complete a challenge to earn Pupen points for the leaderboard.')} {q.data?.semester ? `· ${q.data.semester}` : ''}</p>
      {!rows.length && !q.isLoading ? <p className="mt-4 text-sm text-stone-500">{tx('Momentálně nejsou vypsané žádné výzvy.', 'No challenges at the moment.')}</p> : null}
      <ul className="mt-4 space-y-4">
        {rows.map((c) => {
          const pct = Math.min(100, Math.round((c.approved / c.target_count) * 100));
          const title = en && c.title_en ? c.title_en : c.title_cs;
          const desc = en && c.description_en ? c.description_en : c.description_cs;
          const canLog = c.open && !c.completed && c.approved + c.pending < c.target_count;
          return (
            <li key={c.id} className="rounded-2xl border border-stone-100 dark:border-stone-800 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-black text-stone-900 dark:text-white">{c.completed ? <CheckCircle2 size={14} className="inline mr-1 text-green-600" aria-hidden="true" /> : null}{title}</p>
                  {desc ? <p className="text-sm text-stone-600 dark:text-stone-300">{desc}</p> : null}
                  <p className="text-xs font-bold text-stone-500">{c.semester} · +{c.reward_points} {tx('bodů', 'pts')}{c.due_date ? ` · ${tx('do', 'until')} ${new Date(c.due_date).toLocaleDateString(en ? 'en-GB' : 'cs-CZ')}` : ''}</p>
                </div>
                {canLog ? <button className={primary} onClick={() => setOpenId(openId === c.id ? null : c.id)} aria-expanded={openId === c.id}>{tx('Přihlásit splnění', 'Log completion')}</button> : null}
              </div>
              <div className="mt-3 h-2 w-full rounded-full bg-stone-100 dark:bg-stone-800" role="progressbar" aria-valuemin={0} aria-valuemax={c.target_count} aria-valuenow={c.approved} aria-label={title}>
                <div className="h-2 rounded-full bg-green-600" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1 text-xs font-bold text-stone-500">{c.approved}/{c.target_count}{c.pending ? ` · ${c.pending} ${tx('čeká na schválení', 'pending approval')}` : ''}{!c.open && !c.completed ? ` · ${tx('uzavřeno', 'closed')}` : ''}</p>
              {openId === c.id ? (
                <div className="mt-3 space-y-2">
                  <textarea className={field} rows={2} maxLength={500} placeholder={tx('Co jsi udělal/a? (nepovinné)', 'What did you do? (optional)')} aria-label={tx('Poznámka', 'Note')} value={note} onChange={(e) => setNote(e.target.value)} />
                  <input className={field} type="url" maxLength={500} placeholder={tx('Odkaz na důkaz, např. fotku (nepovinné)', 'Proof link, e.g. a photo (optional)')} aria-label={tx('Odkaz na důkaz', 'Proof link')} value={proof} onChange={(e) => setProof(e.target.value)} />
                  <button className={primary} disabled={busy} onClick={() => submit(c.id)}>{tx('Odeslat', 'Submit')}</button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Link href={`/${lang}/clen/patron`} className="mt-6 inline-flex items-center gap-2 text-sm font-black text-green-700 hover:underline"><Users size={14} /> {tx('Patroni pro prváky – staň se patronem →', 'Freshman mentors – become a mentor →')}</Link>
    </div>
  );
}
