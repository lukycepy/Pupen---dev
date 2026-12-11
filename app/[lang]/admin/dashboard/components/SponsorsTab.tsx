'use client';

import React, { useState } from 'react';

export type SponsorRow = { id: string; name: string; tier: string; logo_url: string | null; website_url: string | null; sort_order: number };
const btn = 'inline-flex items-center rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const input = 'bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const EMPTY = { name: '', tier: 'partner', logo_url: '', website_url: '', sort_order: 0 };

export default function SponsorsTab({ rows, readOnly, busy, onSave, onDelete, tx }: {
  rows: SponsorRow[]; readOnly?: boolean; busy: boolean;
  onSave: (row: Record<string, unknown>) => Promise<void>; onDelete: (id: string) => Promise<void>;
  tx: (cs: string, en: string) => string;
}) {
  const [f, setF] = useState<Record<string, any>>(EMPTY);
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-stone-100 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="py-2 flex items-center justify-between gap-3">
            <span><b>{r.name}</b> · {r.tier} · #{r.sort_order}</span>
            {!readOnly ? <span className="flex gap-2"><button className={btn} onClick={() => setF({ ...r, logo_url: r.logo_url || '', website_url: r.website_url || '' })}>{tx('Upravit', 'Edit')}</button><button className={btn} disabled={busy} onClick={() => onDelete(r.id)}>{tx('Smazat', 'Delete')}</button></span> : null}
          </li>
        ))}
        {!rows.length ? <li className="py-2 text-stone-500">{tx('Žádní sponzoři.', 'No sponsors.')}</li> : null}
      </ul>
      {!readOnly ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <input className={input} placeholder={tx('Název', 'Name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <select className={input} value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value })}>
            {['general', 'main', 'partner', 'raffle_donor'].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <input className={input} placeholder={tx('URL loga', 'Logo URL')} value={f.logo_url} onChange={(e) => setF({ ...f, logo_url: e.target.value })} />
          <input className={input} placeholder={tx('Web', 'Website')} value={f.website_url} onChange={(e) => setF({ ...f, website_url: e.target.value })} />
          <input className={input} type="number" placeholder={tx('Pořadí', 'Order')} value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: e.target.value })} />
          <button className={btn} disabled={busy} onClick={async () => { await onSave(f); setF(EMPTY); }}>{f.id ? tx('Uložit', 'Save') : tx('Přidat', 'Add')}</button>
        </div>
      ) : null}
    </div>
  );
}
