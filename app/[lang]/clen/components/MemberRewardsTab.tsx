'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, FileDown, GraduationCap, Heart, Loader2, Star } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson, authDownload } from '@/lib/http/auth-fetch';
import LeaderboardCard from './LeaderboardCard';
import SemesterChallengesCard from './SemesterChallengesCard';

type Reward = { id: string; title_cs: string; title_en: string | null; description_cs: string; description_en: string | null; cost_points: number; stock: number | null };
type Redemption = { id: string; status: string; cost_points: number; created_at: string; rewards_catalog: { title_cs: string; title_en: string | null } | null };
type RewardsData = { balance: number; ledger: Array<{ id: string; delta: number; reason: string; created_at: string }>; catalog: Reward[]; redemptions: Redemption[] };
type Kudos = { id: string; message: string; created_at: string; from: { name: string } | null; to: { name: string } | null };

const card = 'bg-white dark:bg-stone-900 p-6 md:p-8 rounded-[3rem] border border-stone-100 dark:border-stone-800 shadow-sm';
const btn = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition disabled:opacity-50';
const primary = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 transition disabled:opacity-50';
const field = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';

export default function MemberRewardsTab({ lang }: { lang: string }) {
  const en = lang === 'en';
  const tx = (cs: string, e: string) => (en ? e : cs);
  const locale = en ? 'en-GB' : 'cs-CZ';
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  const rewards = useQuery({ queryKey: ['member_rewards'], queryFn: () => authJson<RewardsData>('/api/member/rewards') });
  const kudos = useQuery({ queryKey: ['member_kudos'], queryFn: () => authJson<{ kudos: Kudos[] }>('/api/member/kudos') });
  const skills = useQuery({ queryKey: ['member_skills'], queryFn: () => authJson<{ skills: string[]; presets: string[] }>('/api/member/skills') });
  const czu = useQuery({ queryKey: ['member_czu'], queryFn: () => authJson<{ email: string | null; verifiedAt: string | null }>('/api/member/czu-email') });

  const [kQuery, setKQuery] = useState('');
  const [kPeople, setKPeople] = useState<Array<{ id: string; name: string }>>([]);
  const [kTo, setKTo] = useState<{ id: string; name: string } | null>(null);
  const [kMsg, setKMsg] = useState('');
  const [custom, setCustom] = useState('');
  const [czuEmail, setCzuEmail] = useState('');
  const [czuCode, setCzuCode] = useState('');
  const [czuSent, setCzuSent] = useState(false);

  const fail = (e: unknown) => showToast(e instanceof Error ? e.message : 'Error', 'error');
  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) showToast(ok, 'success');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const searchPeople = async (q: string) => {
    setKQuery(q);
    if (q.trim().length < 2) return setKPeople([]);
    try {
      const r = await authJson<{ people: Array<{ id: string; name: string }> }>(`/api/member/kudos?q=${encodeURIComponent(q.trim())}`);
      setKPeople(r.people || []);
    } catch {
      setKPeople([]);
    }
  };

  const mySkills = skills.data?.skills || [];
  const saveSkills = (next: string[]) =>
    run('skills', async () => {
      await authJson('/api/member/skills', { method: 'PUT', json: { skills: next } });
      await qc.invalidateQueries({ queryKey: ['member_skills'] });
    });
  const toggleSkill = (s: string) => saveSkills(mySkills.includes(s) ? mySkills.filter((x) => x !== s) : [...mySkills, s]);

  const statusLabel: Record<string, string> = {
    requested: tx('Čeká na schválení', 'Pending'),
    approved: tx('Schváleno', 'Approved'),
    fulfilled: tx('Vyřízeno', 'Fulfilled'),
    rejected: tx('Zamítnuto', 'Rejected'),
    cancelled: tx('Zrušeno', 'Cancelled'),
  };

  if (rewards.isLoading) return <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>;
  const d = rewards.data;

  return (
    <div className="space-y-6">
      <div className={card}>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-2xl font-black text-stone-900 dark:text-white flex items-center gap-2"><Star className="text-amber-500" /> {tx('Pupen body', 'Pupen points')}</h2>
            <p className="text-sm text-stone-500 mt-1">{tx('Body získáváte za aktivitu ve spolku a kudos od ostatních.', 'Earn points for activity and kudos from other members.')}</p>
          </div>
          <div className="text-4xl font-black text-green-600">{d?.balance ?? 0}</div>
        </div>
        {d?.ledger?.length ? (
          <ul className="mt-4 divide-y divide-stone-100 dark:divide-stone-800 text-sm">
            {d.ledger.slice(0, 8).map((l) => (
              <li key={l.id} className="py-2 flex justify-between gap-3">
                <span className="text-stone-600 dark:text-stone-300">{l.reason}</span>
                <span className={`font-black ${l.delta > 0 ? 'text-green-600' : 'text-red-600'}`}>{l.delta > 0 ? `+${l.delta}` : l.delta}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <SemesterChallengesCard lang={lang} />

      <LeaderboardCard />

      <div className={card}>
        <h3 className="text-lg font-black flex items-center gap-2 text-stone-900 dark:text-white"><Award size={18} /> {tx('Katalog odměn', 'Rewards catalog')}</h3>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {(d?.catalog || []).map((r) => {
            const out = r.stock !== null && r.stock <= 0;
            const afford = (d?.balance ?? 0) >= r.cost_points;
            return (
              <div key={r.id} className="rounded-2xl border border-stone-200 dark:border-stone-700 p-4 flex flex-col gap-2">
                <div className="font-black text-stone-900 dark:text-white">{en && r.title_en ? r.title_en : r.title_cs}</div>
                <div className="text-xs text-stone-500 flex-1">{en && r.description_en ? r.description_en : r.description_cs}</div>
                <div className="flex items-center justify-between">
                  <span className="font-black text-amber-600">{r.cost_points} {tx('bodů', 'pts')}{r.stock !== null ? ` · ${tx('zbývá', 'left')} ${r.stock}` : ''}</span>
                  <button
                    className={primary}
                    disabled={out || !afford || busy === `r${r.id}`}
                    onClick={() => run(`r${r.id}`, async () => {
                      await authJson('/api/member/rewards', { method: 'POST', json: { action: 'redeem', rewardId: r.id } });
                      await qc.invalidateQueries({ queryKey: ['member_rewards'] });
                    }, tx('Žádost o odměnu odeslána.', 'Reward requested.'))}
                  >
                    {out ? tx('Vyprodáno', 'Sold out') : tx('Vyměnit', 'Redeem')}
                  </button>
                </div>
              </div>
            );
          })}
          {!d?.catalog?.length ? <p className="text-sm text-stone-500">{tx('Katalog je zatím prázdný.', 'The catalog is empty for now.')}</p> : null}
        </div>
        {d?.redemptions?.length ? (
          <div className="mt-6">
            <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">{tx('Moje výměny', 'My redemptions')}</div>
            <ul className="space-y-2 text-sm">
              {d.redemptions.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3">
                  <span>{(en && x.rewards_catalog?.title_en) || x.rewards_catalog?.title_cs} · {new Date(x.created_at).toLocaleDateString(locale)}</span>
                  <span className="flex items-center gap-2">
                    <span className="font-black text-xs">{statusLabel[x.status] || x.status}</span>
                    {x.status === 'requested' ? (
                      <button className={btn} onClick={() => run(`c${x.id}`, async () => {
                        await authJson('/api/member/rewards', { method: 'POST', json: { action: 'cancel', redemptionId: x.id } });
                        await qc.invalidateQueries({ queryKey: ['member_rewards'] });
                      })}>{tx('Zrušit', 'Cancel')}</button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className={card}>
        <h3 className="text-lg font-black flex items-center gap-2 text-stone-900 dark:text-white"><Heart size={18} className="text-rose-500" /> Kudos</h3>
        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_2fr_auto] items-start">
          <div className="relative">
            <input className={field} placeholder={tx('Komu (jméno)…', 'To (name)…')} value={kTo ? kTo.name : kQuery} onChange={(e) => { setKTo(null); void searchPeople(e.target.value); }} />
            {!kTo && kPeople.length > 0 ? (
              <div className="absolute z-10 mt-1 w-full rounded-xl border border-stone-200 bg-white shadow-lg">
                {kPeople.map((p) => (
                  <button key={p.id} className="block w-full text-left px-3 py-2 text-sm font-bold hover:bg-stone-50" onClick={() => { setKTo(p); setKPeople([]); }}>{p.name}</button>
                ))}
              </div>
            ) : null}
          </div>
          <input className={field} maxLength={280} placeholder={tx('Za co děkuješ?', 'What are you thankful for?')} value={kMsg} onChange={(e) => setKMsg(e.target.value)} />
          <button className={primary} disabled={!kTo || kMsg.trim().length < 3 || busy === 'kudos'} onClick={() => run('kudos', async () => {
            await authJson('/api/member/kudos', { method: 'POST', json: { to: kTo!.id, message: kMsg } });
            setKMsg(''); setKTo(null); setKQuery('');
            await qc.invalidateQueries({ queryKey: ['member_kudos'] });
          }, tx('Poděkování odesláno.', 'Kudos sent.'))}>{tx('Poslat', 'Send')}</button>
        </div>
        <ul className="mt-5 space-y-2 text-sm">
          {(kudos.data?.kudos || []).map((k) => (
            <li key={k.id} className="rounded-2xl bg-stone-50 dark:bg-stone-800 px-4 py-3">
              <span className="font-black">{k.from?.name}</span> → <span className="font-black">{k.to?.name}</span>
              <div className="text-stone-600 dark:text-stone-300">{k.message}</div>
            </li>
          ))}
          {!kudos.data?.kudos?.length ? <li className="text-stone-500">{tx('Zatím žádná poděkování.', 'No kudos yet.')}</li> : null}
        </ul>
      </div>

      <div className={card}>
        <h3 className="text-lg font-black text-stone-900 dark:text-white">{tx('Moje dovednosti', 'My skills')}</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {Array.from(new Set([...(skills.data?.presets || []), ...mySkills])).map((s) => (
            <button key={s} disabled={busy === 'skills'} onClick={() => toggleSkill(s)}
              className={`rounded-full px-3 py-1.5 text-xs font-black border transition ${mySkills.includes(s) ? 'bg-green-600 text-white border-green-600' : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'}`}>{s}</button>
          ))}
        </div>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = custom.trim(); if (v) { void saveSkills([...mySkills, v]); setCustom(''); } }}>
          <input className={field} maxLength={30} placeholder={tx('Vlastní dovednost…', 'Custom skill…')} value={custom} onChange={(e) => setCustom(e.target.value)} />
          <button className={btn} type="submit">{tx('Přidat', 'Add')}</button>
        </form>
      </div>

      <div className={card}>
        <h3 className="text-lg font-black flex items-center gap-2 text-stone-900 dark:text-white"><FileDown size={18} /> {tx('Potvrzení o praxi do CV', 'Experience certificate for your CV')}</h3>
        <p className="text-sm text-stone-500 mt-1">{tx('PDF s členstvím, projekty a odpracovanými dobrovolnickými směnami.', 'PDF with your membership, projects and completed volunteer shifts.')}</p>
        <button className={`${primary} mt-4`} disabled={busy === 'cv'} onClick={() => run('cv', () => authDownload('/api/member/experience-certificate', 'potvrzeni-o-cinnosti.pdf'))}>
          {busy === 'cv' ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />} {tx('Stáhnout PDF', 'Download PDF')}
        </button>
      </div>

      <div className={card}>
        <h3 className="text-lg font-black flex items-center gap-2 text-stone-900 dark:text-white"><GraduationCap size={18} /> {tx('Student ČZU', 'ČZU student')}</h3>
        {czu.data?.verifiedAt ? (
          <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-green-100 text-green-800 px-4 py-2 text-xs font-black uppercase tracking-widest">
            ✓ {tx('Ověřený student ČZU', 'Verified ČZU student')} · {czu.data.email}
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            <p className="text-sm text-stone-500">{tx('Zadejte univerzitní e-mail končící na .czu.cz, pošleme vám ověřovací kód.', 'Enter your university email ending in .czu.cz and we will send you a code.')}</p>
            <div className="flex gap-2 flex-wrap">
              <input className={`${field} max-w-xs`} type="email" placeholder="jmeno@czu.cz" value={czuEmail} onChange={(e) => setCzuEmail(e.target.value)} />
              <button className={btn} disabled={busy === 'czu'} onClick={() => run('czu', async () => {
                await authJson('/api/member/czu-email', { method: 'POST', json: { action: 'send', email: czuEmail } });
                setCzuSent(true);
              }, tx('Kód odeslán.', 'Code sent.'))}>{tx('Poslat kód', 'Send code')}</button>
            </div>
            {czuSent ? (
              <div className="flex gap-2 flex-wrap">
                <input className={`${field} max-w-[10rem]`} inputMode="numeric" maxLength={6} placeholder="123456" value={czuCode} onChange={(e) => setCzuCode(e.target.value)} />
                <button className={primary} disabled={busy === 'czuv'} onClick={() => run('czuv', async () => {
                  await authJson('/api/member/czu-email', { method: 'POST', json: { action: 'verify', code: czuCode } });
                  await qc.invalidateQueries({ queryKey: ['member_czu'] });
                }, tx('E-mail ověřen.', 'Email verified.'))}>{tx('Ověřit', 'Verify')}</button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
