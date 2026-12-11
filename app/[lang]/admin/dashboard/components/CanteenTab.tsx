'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import { dishesToText, normalizeDishes, type CanteenSyncState, type CanteenVenue } from '@/lib/canteen/types';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Row = { id: string; menu_date: string; venue: string; venue_id: string | null; items: unknown; source: string; updated_at: string };
type Payload = { state: CanteenSyncState | null; venues: CanteenVenue[]; rows: Row[] };

const input = 'w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const primary = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 disabled:opacity-50';
const todayStr = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
const EMPTY: Partial<CanteenVenue> = { name: '', operator_name: '', source_type: 'manual', external_id: '', match_name: '', source_url: '', consent_status: 'pending', consent_note: '', is_active: true, sort_order: 0, opening_hours: '' };

export default function CanteenTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const tx = (cs: string, e: string) => (lang === 'en' ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin_canteen'], queryFn: () => authJson<Payload>('/api/admin/canteen') });
  const [date, setDate] = useState(todayStr());
  const [venueId, setVenueId] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Partial<CanteenVenue> | null>(null);

  const state = q.data?.state;
  const venues = q.data?.venues || [];
  const pausedUntil = state?.paused_until && new Date(state.paused_until).getTime() > Date.now() ? state.paused_until : null;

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

  const Toggle = ({ k, label }: { k: 'public_enabled' | 'food_czu_enabled' | 'menicka_email_enabled'; label: string }) => {
    const on = !!state?.[k];
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4">
        <div>
          <div className="text-sm font-black text-stone-800">{label}</div>
          <div className={`text-[10px] font-black uppercase tracking-widest ${on ? 'text-green-700' : 'text-amber-600'}`}>{on ? tx('Zapnuto', 'On') : tx('Připraveno – pozastaveno', 'Ready – paused')}</div>
        </div>
        <button className={on ? btn : primary} disabled={busy || readOnly} onClick={() => call({ action: 'set_state', [k]: !on })}>{on ? tx('Vypnout', 'Turn off') : tx('Zapnout', 'Turn on')}</button>
      </div>
    );
  };

  const field = (k: keyof CanteenVenue, ph: string) => (
    <input className={input} placeholder={ph} value={String(edit?.[k] ?? '')} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
  );

  return (
    <div className="space-y-6">
      <AdminModuleHeader
        title={tx('Menu menzy a restaurací', 'Canteen & restaurant menu')}
        description={tx('Modul je ve výchozím stavu vypnutý. Automatické zdroje se stahují jen u provozoven se schváleným souhlasem.', 'The module is off by default. Automatic sources are only fetched for venues with approved consent.')}
      />

      <AdminPanel className="p-6 space-y-3">
        {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : (
          <>
            <div className="grid gap-3 md:grid-cols-3">
              <Toggle k="public_enabled" label={tx('Zveřejnit jídelníčky na webu', 'Publish menus on the website')} />
              <Toggle k="food_czu_enabled" label={tx('Automatický sync food.czu.cz', 'Automatic sync food.czu.cz')} />
              <Toggle k="menicka_email_enabled" label={tx('Automatický příjem menicka.cz (IMAP)', 'Automatic menicka.cz intake (IMAP)')} />
            </div>
            {pausedUntil || state?.last_error ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 flex items-center justify-between gap-3">
                <div>
                  {pausedUntil ? <div className="font-black">{tx('Sync pozastaven do', 'Sync paused until')}: {new Date(pausedUntil).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' })}</div> : null}
                  {state?.last_error ? <div>{tx('Poslední chyba', 'Last error')}: {state.last_error}</div> : null}
                </div>
                {!readOnly ? <button className={btn} disabled={busy} onClick={() => call({ action: 'clear_pause' })}>{tx('Zrušit pauzu', 'Clear pause')}</button> : null}
              </div>
            ) : null}
            {state?.last_synced_at ? <div className="text-xs text-stone-500">{tx('Poslední úspěšný sync', 'Last successful sync')}: {new Date(state.last_synced_at).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' })}</div> : null}
          </>
        )}
      </AdminPanel>

      <AdminPanel className="p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black uppercase tracking-widest text-stone-700">{tx('Provozovny', 'Venues')}</h3>
          {!readOnly ? <button className={btn} onClick={() => setEdit({ ...EMPTY })}>{tx('Přidat provozovnu', 'Add venue')}</button> : null}
        </div>
        <ul className="divide-y divide-stone-100 text-sm">
          {venues.map((v) => (
            <li key={v.id} className="py-2 flex items-center justify-between gap-2 flex-wrap">
              <span>
                <b>{v.name}</b> · {v.source_type} · <span className={v.consent_status === 'approved' ? 'text-green-700' : 'text-amber-600'}>{v.consent_status}</span>
                {!v.is_active ? <span className="text-stone-400"> · {tx('zavřeno', 'closed')}</span> : null}
                {v.source_type === 'food_czu' && !v.external_id ? <span className="text-stone-400"> · {tx('chybí external_id', 'missing external_id')}</span> : null}
              </span>
              {!readOnly ? (
                <span className="flex gap-2">
                  <button className={btn} onClick={() => setEdit(v)}>{tx('Upravit', 'Edit')}</button>
                  <button className={btn} disabled={busy} onClick={() => call({ action: 'venue_save', ...v, is_active: !v.is_active })}>{v.is_active ? tx('Zavřít', 'Close') : tx('Otevřít', 'Open')}</button>
                  <button className={btn} disabled={busy} onClick={() => { if (confirm(tx('Smazat provozovnu i její menu?', 'Delete the venue and its menus?'))) call({ action: 'venue_delete', id: v.id }); }}>{tx('Smazat', 'Delete')}</button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {edit && !readOnly ? (
          <div className="rounded-2xl border border-stone-200 p-4 space-y-3 bg-stone-50">
            <div className="grid gap-3 md:grid-cols-2">
              {field('name', tx('Název', 'Name'))}
              {field('operator_name', tx('Provozovatel (uvedení zdroje)', 'Operator (source credit)'))}
              <select className={input} value={edit.source_type || 'manual'} onChange={(e) => setEdit({ ...edit, source_type: e.target.value as CanteenVenue['source_type'] })}>
                <option value="food_czu">food_czu</option><option value="menicka_email">menicka_email</option><option value="manual">manual</option>
              </select>
              <select className={input} value={edit.consent_status || 'pending'} onChange={(e) => setEdit({ ...edit, consent_status: e.target.value as CanteenVenue['consent_status'] })}>
                <option value="pending">pending</option><option value="approved">approved</option><option value="manual_only">manual_only</option>
              </select>
              {field('external_id', 'external_id (food.czu.cz)')}
              {field('match_name', 'match_name (menicka.cz)')}
              {field('source_url', tx('Odkaz na původní jídelníček (https://…)', 'Link to the original menu (https://…)'))}
              {field('opening_hours', tx('Otevírací doba', 'Opening hours'))}
              {field('consent_note', tx('Poznámka k souhlasu (datum, kdo)', 'Consent note (date, who)'))}
              <input className={input} type="number" placeholder="sort_order" value={edit.sort_order ?? 0} onChange={(e) => setEdit({ ...edit, sort_order: Number(e.target.value) })} />
            </div>
            <div className="flex gap-2 justify-end">
              <button className={btn} onClick={() => setEdit(null)}>{tx('Zrušit', 'Cancel')}</button>
              <button className={primary} disabled={busy || !edit.name?.trim()} onClick={async () => { if (await call({ action: 'venue_save', ...edit })) setEdit(null); }}>{tx('Uložit provozovnu', 'Save venue')}</button>
            </div>
          </div>
        ) : null}
      </AdminPanel>

      {!readOnly ? (
        <AdminPanel className="p-6 space-y-3">
          <h3 className="text-sm font-black uppercase tracking-widest text-stone-700">{tx('Ruční menu', 'Manual menu')}</h3>
          <div className="text-xs text-stone-500">{tx('Řádek = jídlo: „Kategorie | Název | běžná cena | studentská cena | alergeny“.', 'One dish per line: "Category | Name | regular price | student price | allergens".')}</div>
          <div className="grid gap-3 md:grid-cols-2">
            <input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} />
            <select className={input} value={venueId} onChange={(e) => setVenueId(e.target.value)}>
              <option value="">{tx('Provozovna…', 'Venue…')}</option>
              {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <textarea className={`${input} min-h-40 font-mono`} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Polévka | Kulajda | 35 | 29 | 1,7\nHlavní jídlo | Svíčková | 139 | 119 | 1,3,7'} />
          <div className="flex justify-end">
            <button className={primary} disabled={busy || !venueId || !text.trim()} onClick={async () => { if (await call({ action: 'save', menu_date: date, venue_id: venueId, text })) setText(''); }}>
              {tx('Uložit menu', 'Save menu')}
            </button>
          </div>
        </AdminPanel>
      ) : null}

      <AdminPanel className="p-6">
        <ul className="divide-y divide-stone-100 text-sm">
          {(q.data?.rows || []).map((r) => {
            const items = normalizeDishes(r.items);
            return (
              <li key={r.id} className="py-2 flex items-center justify-between gap-2">
                <span><b>{r.menu_date}</b> · {r.venue} · {items.length} {tx('jídel', 'dishes')} · {r.source}</span>
                {!readOnly ? (
                  <span className="flex gap-2">
                    {r.venue_id ? <button className={btn} onClick={() => { setDate(r.menu_date); setVenueId(r.venue_id || ''); setText(dishesToText(items)); }}>{tx('Upravit', 'Edit')}</button> : null}
                    <button className={btn} disabled={busy} onClick={() => call({ action: 'delete', id: r.id })}>{tx('Smazat', 'Delete')}</button>
                  </span>
                ) : null}
              </li>
            );
          })}
          {!q.data?.rows?.length && !q.isLoading ? <li className="py-2 text-stone-500">{tx('Zatím žádné menu.', 'No menus yet.')}</li> : null}
        </ul>
      </AdminPanel>
    </div>
  );
}
