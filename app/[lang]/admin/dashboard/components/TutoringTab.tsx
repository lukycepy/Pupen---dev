'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Row = {
  id: string; created_at: string; kind: 'offer' | 'request'; subject: string; faculty: string | null;
  price_czk: number | null; price_note: string | null; author_name: string; contact: string;
  description: string | null; status: 'pending' | 'approved' | 'rejected';
};

const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';

export default function TutoringTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const tx = (cs: string, e: string) => (lang === 'en' ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_tutoring'], queryFn: () => authJson<{ rows: Row[] }>('/api/admin/tutoring') });
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [busy, setBusy] = useState(false);

  const call = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await authJson('/api/admin/tutoring', { method: 'POST', json: payload });
      await qc.invalidateQueries({ queryKey: ['admin_tutoring'] });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };
  const rows = (q.data?.rows || []).filter((r) => r.status === filter);

  return (
    <div className="space-y-6">
      <AdminModuleHeader title={tx('Doučování – moderace', 'Tutoring – moderation')} description={tx('Schvalte nebo zamítněte nabídky a poptávky před zveřejněním.', 'Approve or reject offers and requests before they go public.')} />
      <div className="flex gap-2">
        {(['pending', 'approved', 'rejected'] as const).map((s) => (
          <button key={s} className={`${btn} ${filter === s ? 'ring-2 ring-green-500' : ''}`} onClick={() => setFilter(s)}>
            {s === 'pending' ? tx('Čeká', 'Pending') : s === 'approved' ? tx('Schváleno', 'Approved') : tx('Zamítnuto', 'Rejected')}
          </button>
        ))}
      </div>
      <AdminPanel className="p-6">
        {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : (
          <ul className="divide-y divide-stone-100 text-sm">
            {rows.map((r) => (
              <li key={r.id} className="py-3 flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div><b>{r.subject}</b> · {r.kind === 'offer' ? tx('nabídka', 'offer') : tx('poptávka', 'request')}{r.faculty ? ` · ${r.faculty}` : ''}</div>
                  <div className="text-stone-500">{r.author_name} · {r.contact} · {r.price_czk != null ? `${r.price_czk} Kč` : r.price_note || tx('dohodou', 'negotiable')}</div>
                  {r.description ? <div className="text-stone-600">{r.description}</div> : null}
                </div>
                {!readOnly ? (
                  <span className="flex gap-2 shrink-0">
                    {r.status !== 'approved' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'moderate', id: r.id, status: 'approved' })}>{tx('Schválit', 'Approve')}</button> : null}
                    {r.status !== 'rejected' ? <button className={btn} disabled={busy} onClick={() => call({ action: 'moderate', id: r.id, status: 'rejected' })}>{tx('Zamítnout', 'Reject')}</button> : null}
                    <button className={btn} disabled={busy} onClick={() => call({ action: 'delete', id: r.id })}>{tx('Smazat', 'Delete')}</button>
                  </span>
                ) : null}
              </li>
            ))}
            {!rows.length ? <li className="py-2 text-stone-500">{tx('Nic k zobrazení.', 'Nothing to show.')}</li> : null}
          </ul>
        )}
      </AdminPanel>
    </div>
  );
}
