'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import { menuItemsToText, type MenuItem } from '@/lib/canteen/menu';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Row = { id: string; menu_date: string; venue: string; items: MenuItem[]; updated_at: string };

const input = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const primary = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 disabled:opacity-50';
const VENUES = ['Menza ČZU', 'Bufet PEF', 'Bufet TF'];
const todayStr = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });

export default function CanteenTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const tx = (cs: string, e: string) => (lang === 'en' ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_canteen'], queryFn: () => authJson<{ rows: Row[] }>('/api/admin/canteen') });
  const [date, setDate] = useState(todayStr());
  const [venue, setVenue] = useState(VENUES[0]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const call = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await authJson('/api/admin/canteen', { method: 'POST', json: payload });
      await qc.invalidateQueries({ queryKey: ['admin_canteen'] });
      showToast(tx('Uloženo.', 'Saved.'), 'success');
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminModuleHeader
        title={tx('Menu menzy a bufetů', 'Canteen & buffet menu')}
        description={tx('Jedno jídlo na řádek, volitelně „Název | cena | poznámka“.', 'One dish per line, optionally "Name | price | note".')}
      />
      {!readOnly ? (
        <AdminPanel className="p-6 space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} />
            <input className={input} list="canteen-venues" value={venue} onChange={(e) => setVenue(e.target.value)} placeholder={tx('Provozovna', 'Venue')} />
            <datalist id="canteen-venues">{VENUES.map((v) => <option key={v} value={v} />)}</datalist>
          </div>
          <textarea className={`${input} min-h-40 font-mono`} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Svíčková | 119 Kč | alergeny 1,3,7\nPolévka dne | 29 Kč'} />
          <div className="flex justify-end">
            <button className={primary} disabled={busy || !venue.trim() || !text.trim()} onClick={async () => { if (await call({ action: 'save', menu_date: date, venue, text })) setText(''); }}>
              {tx('Uložit menu', 'Save menu')}
            </button>
          </div>
        </AdminPanel>
      ) : null}
      <AdminPanel className="p-6">
        {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : (
          <ul className="divide-y divide-stone-100 text-sm">
            {(q.data?.rows || []).map((r) => (
              <li key={r.id} className="py-2 flex items-center justify-between gap-2">
                <span><b>{r.menu_date}</b> · {r.venue} · {r.items.length} {tx('jídel', 'dishes')}</span>
                {!readOnly ? (
                  <span className="flex gap-2">
                    <button className={btn} onClick={() => { setDate(r.menu_date); setVenue(r.venue); setText(menuItemsToText(r.items)); }}>{tx('Upravit', 'Edit')}</button>
                    <button className={btn} disabled={busy} onClick={() => call({ action: 'delete', id: r.id })}>{tx('Smazat', 'Delete')}</button>
                  </span>
                ) : null}
              </li>
            ))}
            {!q.data?.rows?.length ? <li className="py-2 text-stone-500">{tx('Zatím žádné menu.', 'No menus yet.')}</li> : null}
          </ul>
        )}
      </AdminPanel>
    </div>
  );
}
