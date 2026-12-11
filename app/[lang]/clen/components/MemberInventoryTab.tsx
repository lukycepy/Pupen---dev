'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { authJson } from '@/lib/http/auth-fetch';
import { useToast } from '@/app/context/ToastContext';
import { INVENTORY_CATEGORY_LABELS, LOAN_STATUS_LABELS } from '@/lib/ops/inventory';

type Item = { id: string; name: string; category: string; location: string | null; total_qty: number; available: number; note: string | null };
type Loan = { id: string; item_id: string; qty: number; date_from: string; date_to: string; status: string; purpose: string | null };

const card = 'bg-white dark:bg-stone-900 p-6 md:p-8 rounded-[3rem] border border-stone-100 dark:border-stone-800 shadow-sm';
const input = 'bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm text-stone-800';

export default function MemberInventoryTab({ lang }: { lang: string }) {
  const en = lang === 'en';
  const tx = (cs: string, e: string) => (en ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState({ qty: 1, date_from: '', date_to: '', purpose: '' });
  const q = useQuery({ queryKey: ['member_inventory'], queryFn: () => authJson<{ items: Item[]; loans: Loan[] }>('/api/member/inventory') });
  const items = q.data?.items || [];
  const name = (id: string) => items.find((i) => i.id === id)?.name || '—';
  const send = async (itemId: string) => {
    try {
      await authJson('/api/member/inventory', { method: 'POST', json: { item_id: itemId, ...f } });
      showToast(tx('Žádost odeslána.', 'Request sent.'), 'success');
      setOpen(null);
      await qc.invalidateQueries({ queryKey: ['member_inventory'] });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    }
  };
  return (
    <div className="space-y-6">
      <div className={card}>
        <h2 className="mb-4 text-2xl font-black">{tx('Vybavení spolku', 'Association gear')}</h2>
        {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : null}
        <div className="space-y-2">
          {items.map((i) => (
            <div key={i.id} className="rounded-2xl border border-stone-200 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-bold">{i.name}</div>
                  <div className="text-xs text-stone-500">{en ? INVENTORY_CATEGORY_LABELS[i.category]?.en : INVENTORY_CATEGORY_LABELS[i.category]?.cs}{i.location ? ` · ${i.location}` : ''} · {tx('volných', 'available')} {i.available}/{i.total_qty}</div>
                </div>
                <button className="rounded-xl border border-stone-200 px-3 py-2 text-[10px] font-black uppercase tracking-widest" onClick={() => setOpen(open === i.id ? null : i.id)}>{tx('Požádat o půjčení', 'Request loan')}</button>
              </div>
              {open === i.id ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <input type="number" min={1} max={i.total_qty} className={`${input} w-20`} value={f.qty} onChange={(e) => setF({ ...f, qty: Number(e.target.value) })} />
                  <input type="date" className={input} value={f.date_from} onChange={(e) => setF({ ...f, date_from: e.target.value })} />
                  <input type="date" className={input} value={f.date_to} onChange={(e) => setF({ ...f, date_to: e.target.value })} />
                  <input className={input} placeholder={tx('Účel / akce', 'Purpose / event')} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} />
                  <button className="rounded-xl bg-green-600 px-3 py-2 text-[10px] font-black uppercase tracking-widest text-white" onClick={() => void send(i.id)}>{tx('Odeslat', 'Send')}</button>
                </div>
              ) : null}
            </div>
          ))}
          {!items.length && !q.isLoading ? <p className="text-sm text-stone-400">{tx('Zatím žádné vybavení.', 'No gear yet.')}</p> : null}
        </div>
      </div>
      {(q.data?.loans || []).length ? (
        <div className={card}>
          <h3 className="mb-3 text-lg font-black">{tx('Moje výpůjčky', 'My loans')}</h3>
          <ul className="space-y-1 text-sm">
            {q.data!.loans.map((l) => <li key={l.id}>{name(l.item_id)} × {l.qty} · {l.date_from} → {l.date_to} · <b>{en ? LOAN_STATUS_LABELS[l.status]?.en : LOAN_STATUS_LABELS[l.status]?.cs}</b></li>)}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
