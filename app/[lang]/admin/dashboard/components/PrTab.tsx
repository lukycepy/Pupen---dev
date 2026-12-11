'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Link = { id: string; title_cs: string; title_en: string | null; url: string; highlight: boolean; sort_order: number; is_active: boolean; clicks_count: number };
type Item = { id: string; kind: string; label_cs: string; label_en: string | null; value: string; sort_order: number; is_active: boolean };

const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const input = 'bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const EMPTY_LINK = { title_cs: '', title_en: '', url: '', highlight: false, sort_order: 0 };
const EMPTY_ITEM = { kind: 'stat', label_cs: '', label_en: '', value: '', sort_order: 0 };

export default function PrTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const tx = (cs: string, e: string) => (lang === 'en' ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_pr'], queryFn: () => authJson<{ links: Link[]; items: Item[] }>('/api/admin/pr') });
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<Record<string, any>>(EMPTY_LINK);
  const [item, setItem] = useState<Record<string, any>>(EMPTY_ITEM);

  const call = async (payload: Record<string, unknown>, after?: () => void) => {
    setBusy(true);
    try {
      await authJson('/api/admin/pr', { method: 'POST', json: payload });
      await qc.invalidateQueries({ queryKey: ['admin_pr'] });
      after?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };
  const links = q.data?.links || [];
  const items = q.data?.items || [];

  return (
    <div className="space-y-6">
      <AdminModuleHeader title={tx('PR & média', 'PR & media')} description={tx('Odkazy pro /ig a položky press kitu (/pro-media).', 'Links for /ig and press kit items (/pro-media).')} />

      <AdminPanel className="p-6 space-y-4">
        <h3 className="text-xs font-black uppercase tracking-widest">{tx('Link in bio (/ig)', 'Link in bio (/ig)')}</h3>
        {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : (
          <ul className="divide-y divide-stone-100 text-sm">
            {links.map((l) => (
              <li key={l.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <b>{l.title_cs}</b>{l.highlight ? ' ★' : ''} · #{l.sort_order} · {l.clicks_count} {tx('kliků', 'clicks')}{!l.is_active ? ` · ${tx('vypnuto', 'off')}` : ''}
                  <div className="text-stone-500 break-all">{l.url}</div>
                </div>
                {!readOnly ? (
                  <span className="flex gap-2 shrink-0">
                    <button className={btn} disabled={busy} onClick={() => setLink({ ...l, title_en: l.title_en || '' })}>{tx('Upravit', 'Edit')}</button>
                    <button className={btn} disabled={busy} onClick={() => call({ action: 'link_save', ...l, is_active: !l.is_active })}>{l.is_active ? tx('Vypnout', 'Disable') : tx('Zapnout', 'Enable')}</button>
                    <button className={btn} disabled={busy} onClick={() => call({ action: 'link_delete', id: l.id })}>{tx('Smazat', 'Delete')}</button>
                  </span>
                ) : null}
              </li>
            ))}
            {!links.length ? <li className="py-2 text-stone-500">{tx('Zatím žádné odkazy.', 'No links yet.')}</li> : null}
          </ul>
        )}
        {!readOnly ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <input className={input} placeholder="Název CS" value={link.title_cs} onChange={(e) => setLink({ ...link, title_cs: e.target.value })} />
            <input className={input} placeholder="Title EN" value={link.title_en || ''} onChange={(e) => setLink({ ...link, title_en: e.target.value })} />
            <input className={input} placeholder="URL (https://… nebo /cs/…)" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} />
            <input className={input} type="number" placeholder={tx('Pořadí', 'Order')} value={link.sort_order} onChange={(e) => setLink({ ...link, sort_order: e.target.value })} />
            <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={!!link.highlight} onChange={(e) => setLink({ ...link, highlight: e.target.checked })} />{tx('Zvýraznit', 'Highlight')}</label>
            <button className={btn} disabled={busy} onClick={() => call({ action: 'link_save', ...link }, () => setLink(EMPTY_LINK))}>{link.id ? tx('Uložit změny', 'Save changes') : tx('Přidat odkaz', 'Add link')}</button>
          </div>
        ) : null}
      </AdminPanel>

      <AdminPanel className="p-6 space-y-4">
        <h3 className="text-xs font-black uppercase tracking-widest">{tx('Press kit (/pro-media)', 'Press kit (/pro-media)')}</h3>
        <ul className="divide-y divide-stone-100 text-sm">
          {items.map((i) => (
            <li key={i.id} className="py-3 flex items-center justify-between gap-3">
              <div><b>{i.label_cs}</b> · {i.kind} · #{i.sort_order}{!i.is_active ? ` · ${tx('vypnuto', 'off')}` : ''}<div className="text-stone-500 break-all">{i.value}</div></div>
              {!readOnly ? (
                <span className="flex gap-2 shrink-0">
                  <button className={btn} disabled={busy} onClick={() => setItem({ ...i, label_en: i.label_en || '' })}>{tx('Upravit', 'Edit')}</button>
                  <button className={btn} disabled={busy} onClick={() => call({ action: 'item_save', ...i, is_active: !i.is_active })}>{i.is_active ? tx('Vypnout', 'Disable') : tx('Zapnout', 'Enable')}</button>
                  <button className={btn} disabled={busy} onClick={() => call({ action: 'item_delete', id: i.id })}>{tx('Smazat', 'Delete')}</button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {!readOnly ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <select className={input} value={item.kind} onChange={(e) => setItem({ ...item, kind: e.target.value })}>
              {['stat', 'file', 'link', 'color', 'contact'].map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <input className={input} type="number" placeholder={tx('Pořadí', 'Order')} value={item.sort_order} onChange={(e) => setItem({ ...item, sort_order: e.target.value })} />
            <input className={input} placeholder="Popisek CS" value={item.label_cs} onChange={(e) => setItem({ ...item, label_cs: e.target.value })} />
            <input className={input} placeholder="Label EN" value={item.label_en || ''} onChange={(e) => setItem({ ...item, label_en: e.target.value })} />
            <input className={`${input} md:col-span-2`} placeholder={tx('Hodnota (číslo, URL souboru, #HEX, e-mail)', 'Value (number, file URL, #HEX, email)')} value={item.value} onChange={(e) => setItem({ ...item, value: e.target.value })} />
            <button className={btn} disabled={busy} onClick={() => call({ action: 'item_save', ...item }, () => setItem(EMPTY_ITEM))}>{item.id ? tx('Uložit změny', 'Save changes') : tx('Přidat položku', 'Add item')}</button>
          </div>
        ) : null}
      </AdminPanel>
    </div>
  );
}
