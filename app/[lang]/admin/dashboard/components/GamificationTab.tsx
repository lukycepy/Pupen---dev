'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EyeOff, Loader2, Plus, Star } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';
import PersonPicker from './PersonPicker';
import ChallengesAdminPanel from './ChallengesAdminPanel';

type Reward = { id: string; title_cs: string; title_en: string | null; description_cs: string; description_en: string | null; cost_points: number; stock: number | null; is_active: boolean; sort_order: number };
type Red = { id: string; user_name: string; cost_points: number; status: string; created_at: string; rewards_catalog: { title_cs: string } | null };
type Data = {
  rewards: Reward[]; redemptions: Red[]; top: Array<{ id: string; name: string; points: number }>;
  kudos: Array<{ id: string; from_name: string; to_name: string; message: string; is_hidden: boolean; created_at: string }>;
};

const input = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const primary = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 disabled:opacity-50';
const EMPTY = { id: '', title_cs: '', title_en: '', description_cs: '', description_en: '', cost_points: 50, stock: '' as string | number, is_active: true, sort_order: 0 };

export default function GamificationTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const en = lang === 'en';
  const tx = (cs: string, e: string) => (en ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_gamification'], queryFn: () => authJson<Data>('/api/admin/gamification') });
  const [draft, setDraft] = useState<typeof EMPTY | null>(null);
  const [adj, setAdj] = useState<{ userId: string; delta: string; reason: string }>({ userId: '', delta: '', reason: '' });
  const [adjName, setAdjName] = useState('');
  const [busy, setBusy] = useState(false);

  const call = async (payload: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    try {
      await authJson('/api/admin/gamification', { method: 'POST', json: payload });
      await qc.invalidateQueries({ queryKey: ['admin_gamification'] });
      if (ok) showToast(ok, 'success');
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const d = q.data;
  if (q.isLoading) return <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>;

  return (
    <div className="space-y-6">
      <AdminModuleHeader title={tx('Pupen body a odměny', 'Pupen points & rewards')} description={tx('Semestrální výzvy, katalog odměn, žádosti o výměnu, ruční úprava bodů a moderace kudos.', 'Semester challenges, rewards catalog, redemption requests, manual point adjustments and kudos moderation.')}
        actions={!readOnly ? <button className={primary} onClick={() => setDraft({ ...EMPTY })}><Plus size={14} /> {tx('Nová odměna', 'New reward')}</button> : null} />

      <ChallengesAdminPanel lang={lang} readOnly={readOnly} />

      <AdminPanel className="p-6">
        <h3 className="font-black mb-3">{tx('Žádosti o výměnu', 'Redemption requests')}</h3>
        <ul className="space-y-2 text-sm">
          {(d?.redemptions || []).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2">
              <span><b>{r.user_name}</b> · {r.rewards_catalog?.title_cs} · {r.cost_points} {tx('b.', 'pts')} · {new Date(r.created_at).toLocaleDateString(en ? 'en-GB' : 'cs-CZ')}</span>
              <span className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">{r.status}</span>
                {!readOnly && (r.status === 'requested' || r.status === 'approved') ? (
                  <>
                    {r.status === 'requested' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'redemption_decide', id: r.id, status: 'approved' })}>{tx('Schválit', 'Approve')}</button> : null}
                    <button className={btn} disabled={busy} onClick={() => call({ action: 'redemption_decide', id: r.id, status: 'fulfilled' })}>{tx('Vyřízeno', 'Fulfilled')}</button>
                    <button className={btn} disabled={busy} onClick={() => call({ action: 'redemption_decide', id: r.id, status: 'rejected' }, tx('Zamítnuto, body vráceny.', 'Rejected, points refunded.'))}>{tx('Zamítnout', 'Reject')}</button>
                  </>
                ) : null}
              </span>
            </li>
          ))}
          {!d?.redemptions?.length ? <li className="text-stone-500">{tx('Žádné žádosti.', 'No requests.')}</li> : null}
        </ul>
      </AdminPanel>

      <AdminPanel className="p-6">
        <h3 className="font-black mb-3">{tx('Katalog odměn', 'Rewards catalog')}</h3>
        <ul className="space-y-2 text-sm">
          {(d?.rewards || []).map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2">
              <span className={r.is_active ? '' : 'opacity-50'}><b>{r.title_cs}</b> · {r.cost_points} {tx('b.', 'pts')}{r.stock !== null ? ` · ${tx('sklad', 'stock')} ${r.stock}` : ''}</span>
              {!readOnly ? (
                <span className="flex gap-2">
                  <button className={btn} onClick={() => setDraft({ ...r, title_en: r.title_en || '', description_en: r.description_en || '', stock: r.stock ?? '' })}>{tx('Upravit', 'Edit')}</button>
                  <button className={btn} disabled={busy} onClick={() => call({ action: 'reward_delete', id: r.id })}>{tx('Smazat', 'Delete')}</button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {draft ? (
          <div className="mt-4 grid gap-3 md:grid-cols-2 rounded-2xl border border-stone-200 p-4">
            <input className={input} placeholder="Název (CS)" value={draft.title_cs} onChange={(e) => setDraft({ ...draft, title_cs: e.target.value })} />
            <input className={input} placeholder="Title (EN)" value={draft.title_en} onChange={(e) => setDraft({ ...draft, title_en: e.target.value })} />
            <input className={input} placeholder="Popis (CS)" value={draft.description_cs} onChange={(e) => setDraft({ ...draft, description_cs: e.target.value })} />
            <input className={input} placeholder="Description (EN)" value={draft.description_en} onChange={(e) => setDraft({ ...draft, description_en: e.target.value })} />
            <input className={input} type="number" min={1} placeholder={tx('Cena v bodech', 'Cost')} value={draft.cost_points} onChange={(e) => setDraft({ ...draft, cost_points: Number(e.target.value) })} />
            <input className={input} type="number" min={0} placeholder={tx('Sklad (prázdné = neomezeno)', 'Stock (empty = unlimited)')} value={draft.stock} onChange={(e) => setDraft({ ...draft, stock: e.target.value })} />
            <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.is_active} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })} /> {tx('Aktivní', 'Active')}</label>
            <div className="flex gap-2 justify-end">
              <button className={btn} onClick={() => setDraft(null)}>{tx('Zrušit', 'Cancel')}</button>
              <button className={primary} disabled={busy} onClick={async () => { if (await call({ action: 'reward_save', ...draft, id: draft.id || undefined }, tx('Uloženo.', 'Saved.'))) setDraft(null); }}>{tx('Uložit', 'Save')}</button>
            </div>
          </div>
        ) : null}
      </AdminPanel>

      {!readOnly ? (
        <AdminPanel className="p-6">
          <h3 className="font-black mb-3 flex items-center gap-2"><Star size={16} /> {tx('Ruční úprava bodů', 'Manual point adjustment')}</h3>
          <div className="grid gap-3 md:grid-cols-[2fr_1fr_2fr_auto] items-end">
            <div><PersonPicker placeholder={adj.userId ? `✓ ${adjName}` : tx('Člen…', 'Member…')} onPick={(p) => { setAdj({ ...adj, userId: p.id }); setAdjName([p.first_name, p.last_name].filter(Boolean).join(' ') || p.email || ''); }} /></div>
            <input className={input} type="number" placeholder="+10 / -5" value={adj.delta} onChange={(e) => setAdj({ ...adj, delta: e.target.value })} />
            <input className={input} placeholder={tx('Důvod', 'Reason')} value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} />
            <button className={primary} disabled={busy || !adj.userId || !adj.delta || adj.reason.trim().length < 2}
              onClick={async () => { if (await call({ action: 'adjust', userId: adj.userId, delta: Number(adj.delta), reason: adj.reason }, tx('Body upraveny.', 'Points updated.'))) setAdj({ userId: '', delta: '', reason: '' }); }}>{tx('Použít', 'Apply')}</button>
          </div>
        </AdminPanel>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <AdminPanel className="p-6">
          <h3 className="font-black mb-3">{tx('Nejvíce bodů', 'Top balances')}</h3>
          <ol className="space-y-1 text-sm">{(d?.top || []).map((t) => <li key={t.id} className="flex justify-between"><span>{t.name}</span><b>{t.points}</b></li>)}</ol>
        </AdminPanel>
        <AdminPanel className="p-6">
          <h3 className="font-black mb-3">Kudos</h3>
          <ul className="space-y-2 text-sm max-h-80 overflow-auto">
            {(d?.kudos || []).map((k) => (
              <li key={k.id} className={`flex justify-between gap-2 ${k.is_hidden ? 'opacity-40' : ''}`}>
                <span><b>{k.from_name}</b> → <b>{k.to_name}</b>: {k.message}</span>
                {!readOnly ? <button className={btn} disabled={busy} title={tx('Skrýt / zobrazit', 'Hide / show')} onClick={() => call({ action: 'kudos_hide', id: k.id, hidden: !k.is_hidden })}><EyeOff size={12} /></button> : null}
              </li>
            ))}
          </ul>
        </AdminPanel>
      </div>
    </div>
  );
}
