'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Req = { id: string; email: string | null; request_type: string; status: string; due_at: string; created_at: string; days_left: number; note: string | null };
type Consent = { id: string; email: string | null; consent_type: string; granted: boolean; version: string | null; source: string | null; created_at: string };

const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';

export default function GdprTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const en = lang === 'en';
  const tx = (cs: string, e: string) => (en ? e : cs);
  const locale = en ? 'en-GB' : 'cs-CZ';
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const q = useQuery({ queryKey: ['admin_gdpr', email], queryFn: () => authJson<{ requests: Req[]; consents: Consent[] }>(`/api/admin/gdpr${email.trim() ? `?email=${encodeURIComponent(email.trim())}` : ''}`) });

  const setStatus = async (id: string, status: string) => {
    try {
      await authJson('/api/admin/gdpr', { method: 'POST', json: { id, status } });
      await qc.invalidateQueries({ queryKey: ['admin_gdpr'] });
      showToast(tx('Uloženo.', 'Saved.'), 'success');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    }
  };
  const open = (q.data?.requests || []).filter((r) => r.status === 'open');
  const urgent = open.filter((r) => r.days_left <= 5).length;
  const chip = (r: Req) => (r.status !== 'open' ? 'bg-stone-100 text-stone-500' : r.days_left < 0 ? 'bg-red-600 text-white' : r.days_left <= 5 ? 'bg-red-100 text-red-700' : r.days_left <= 14 ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800');

  return (
    <div className="space-y-6">
      <AdminModuleHeader title="GDPR" description={tx('Žádosti subjektů údajů se zákonnou lhůtou 30 dnů a záznam souhlasů.', 'Data subject requests with the statutory 30-day deadline and the consent log.')} />
      {urgent > 0 ? <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-black uppercase tracking-widest text-red-700">{tx(`Blíží se lhůta: ${urgent} žádostí`, `Deadline approaching: ${urgent} requests`)}</div> : null}
      <AdminPanel className="p-6">
        <h3 className="font-black mb-3">{tx('Žádosti', 'Requests')}</h3>
        {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : (
          <ul className="space-y-2 text-sm">
            {(q.data?.requests || []).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2">
                <span><b>{r.request_type}</b> · {r.email || '—'} · {new Date(r.created_at).toLocaleDateString(locale)}</span>
                <span className="flex items-center gap-2">
                  <span className={`rounded-lg px-2 py-1 text-[10px] font-black uppercase tracking-widest ${chip(r)}`}>
                    {r.status === 'open' ? (r.days_left < 0 ? tx(`Po lhůtě ${-r.days_left} d`, `${-r.days_left} d overdue`) : tx(`Zbývá ${r.days_left} d`, `${r.days_left} d left`)) : r.status}
                  </span>
                  {!readOnly && r.status === 'open' ? (
                    <>
                      <button className={btn} onClick={() => setStatus(r.id, 'done')}>{tx('Vyřízeno', 'Done')}</button>
                      <button className={btn} onClick={() => setStatus(r.id, 'rejected')}>{tx('Zamítnout', 'Reject')}</button>
                    </>
                  ) : null}
                </span>
              </li>
            ))}
            {!q.data?.requests?.length ? <li className="text-stone-500">{tx('Žádné žádosti.', 'No requests.')}</li> : null}
          </ul>
        )}
      </AdminPanel>
      <AdminPanel className="p-6">
        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
          <h3 className="font-black">{tx('Záznam souhlasů', 'Consent log')}</h3>
          <input className="bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold outline-none" placeholder={tx('Filtr e-mailu…', 'Filter by email…')} value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <ul className="space-y-1 text-sm max-h-96 overflow-auto">
          {(q.data?.consents || []).map((c) => (
            <li key={c.id} className="flex justify-between gap-2">
              <span>{c.email || '—'} · {c.consent_type} · <b className={c.granted ? 'text-green-600' : 'text-red-600'}>{c.granted ? tx('udělen', 'granted') : tx('odvolán', 'withdrawn')}</b> · v{c.version || '—'}</span>
              <span className="text-stone-400">{new Date(c.created_at).toLocaleString(locale)}</span>
            </li>
          ))}
        </ul>
      </AdminPanel>
    </div>
  );
}
