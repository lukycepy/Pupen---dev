'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Crown, Download, Loader2, Search } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authDownload, authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';

type Zone = 'main_hall' | 'balcony' | 'vip';
type Table = { id: string; table_number: number; label: string | null; capacity: number; zone: Zone; pos_x: number; pos_y: number; status: string; occupied: number; free: number };
type Booking = { id: string; table_id: string | null; group_name: string; contact_name: string; contact_email: string; seats_requested: number; whole_table: boolean; note: string | null; status: string; created_at: string };
type Guest = { id: string; guest_name: string; guest_email: string | null; group_name: string | null; is_vip: boolean; vip_note: string | null; checked_in_at: string | null; table_id: string | null; table_number: number | null; seat_number: number | null };
type Data = { seating_enabled: boolean; tables: Table[]; bookings: Booking[]; guests: Guest[] };

const btn = 'inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const input = 'bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const h3 = 'text-xs font-black uppercase tracking-widest';
const ZONES: Zone[] = ['main_hall', 'balcony', 'vip'];
const EMPTY_TABLE = { id: '', table_number: 1, label: '', capacity: 8, zone: 'main_hall' as Zone, pos_x: 10, pos_y: 10, status: 'available' };
const EMPTY_GUEST = { id: '', guest_name: '', guest_email: '', group_name: '', is_vip: false, vip_note: '' };

/** Ples: zasedací pořádek, rezervace stolů, seznam hostů a VIP s odbavením u vstupu. */
export default function BallTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const tx = (cs: string, e: string) => (lang === 'en' ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [eventId, setEventId] = useState('');
  const [table, setTable] = useState(EMPTY_TABLE);
  const [guest, setGuest] = useState(EMPTY_GUEST);
  const [query, setQuery] = useState('');
  const [vipOnly, setVipOnly] = useState(false);
  const [bulk, setBulk] = useState('');
  const [grp, setGrp] = useState({ group_name: '', table_id: '' });
  const [bookingTable, setBookingTable] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const evs = useQuery({ queryKey: ['admin_ball_events'], queryFn: () => authJson<{ events: { id: string; title: string; date: string }[] }>('/api/admin/ball') });
  const key = ['admin_ball', eventId];
  const q = useQuery({ queryKey: key, enabled: !!eventId, queryFn: () => authJson<Data>(`/api/admin/ball?event=${eventId}`) });
  const d = q.data;
  const zoneLabel: Record<Zone, string> = { main_hall: tx('Hlavní sál', 'Main hall'), balcony: tx('Balkon', 'Balcony'), vip: 'VIP' };

  const call = async (payload: Record<string, unknown>, okMsg?: string) => {
    setBusy(true);
    try {
      const res = await authJson<Record<string, unknown>>('/api/admin/ball', { method: 'POST', json: { event_id: eventId, ...payload } });
      await qc.invalidateQueries({ queryKey: key });
      if (okMsg) showToast(okMsg, 'success');
      return res;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const guests = useMemo(() => {
    const s = query.trim().toLowerCase();
    return (d?.guests || []).filter((g) => (!vipOnly || g.is_vip) && (!s || [g.guest_name, g.guest_email, g.group_name, g.table_number != null ? String(g.table_number) : ''].some((v) => String(v || '').toLowerCase().includes(s))));
  }, [d?.guests, query, vipOnly]);
  const groups = useMemo(() => [...new Set((d?.guests || []).map((g) => g.group_name).filter(Boolean) as string[])].sort(), [d?.guests]);
  const stats = useMemo(() => {
    const all = d?.guests || [];
    return { total: all.length, checked: all.filter((g) => g.checked_in_at).length, vip: all.filter((g) => g.is_vip).length, seated: all.filter((g) => g.table_id).length };
  }, [d?.guests]);
  const tableOpts = (d?.tables || []).map((t) => <option key={t.id} value={t.id}>{tx('Stůl', 'Table')} {t.table_number}{t.label ? ` · ${t.label}` : ''} ({t.free}/{t.capacity})</option>);

  return (
    <div className="space-y-6">
      <AdminModuleHeader title={tx('Ples – stoly a hosté', 'Ball – tables & guests')} description={tx('Zasedací pořádek podle zón, rezervace stolů pro skupiny, seznam hostů a VIP s odbavením u vstupu.', 'Seating plan by zone, table bookings for groups, guest & VIP list with door check-in.')} />
      <select className={`${input} w-full`} value={eventId} onChange={(e) => setEventId(e.target.value)} aria-label={tx('Akce', 'Event')}>
        <option value="">{tx('— vyberte akci —', '— select event —')}</option>
        {(evs.data?.events || []).map((e) => <option key={e.id} value={e.id}>{e.title} ({new Date(e.date).toLocaleDateString('cs-CZ')})</option>)}
      </select>
      {eventId && q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : null}
      {eventId && d ? (
        <>
          <AdminPanel className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={h3}>{tx('Mapa stolů', 'Table map')}</h3>
              <span className="flex flex-wrap gap-2">
                {!readOnly ? <button className={btn} disabled={busy} onClick={() => call({ action: 'seating_toggle', enabled: !d.seating_enabled })}>{d.seating_enabled ? tx('Skrýt veřejnou mapu', 'Hide public map') : tx('Zveřejnit mapu a rezervace', 'Publish map & bookings')}</button> : null}
                <a className={btn} href={`/${lang}/akce/${eventId}/stoly`} target="_blank" rel="noopener noreferrer">{tx('Veřejný pohled', 'Public view')}</a>
              </span>
            </div>
            {ZONES.map((z) => {
              const rows = d.tables.filter((t) => t.zone === z);
              if (!rows.length) return null;
              return (
                <div key={z} className="space-y-1">
                  <p className="text-xs font-bold text-stone-500">{zoneLabel[z]} · {rows.reduce((s, t) => s + t.occupied, 0)}/{rows.reduce((s, t) => s + t.capacity, 0)}</p>
                  <div className="relative aspect-[16/7] w-full rounded-2xl border border-stone-200 bg-stone-50">
                    {rows.map((t) => (
                      <button key={t.id} type="button" onClick={() => setTable({ ...t, label: t.label || '' })} title={`${t.label || ''} ${t.occupied}/${t.capacity}`}
                        style={{ left: `${Math.min(94, t.pos_x)}%`, top: `${Math.min(82, t.pos_y)}%` }}
                        className={`absolute flex h-11 w-11 flex-col items-center justify-center rounded-full border-2 text-[10px] font-black ${t.status === 'blocked' ? 'bg-stone-300 border-stone-500' : t.status === 'reserved' ? 'bg-amber-200 border-amber-500' : t.free === 0 ? 'bg-red-200 border-red-500' : 'bg-green-200 border-green-600'} ${table.id === t.id ? 'ring-2 ring-stone-900' : ''}`}>
                        <span>{t.table_number}</span><span>{t.occupied}/{t.capacity}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {!d.tables.length ? <p className="text-sm text-stone-500">{tx('Zatím žádné stoly.', 'No tables yet.')}</p> : null}
            {!readOnly ? (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <input className={input} type="number" min={1} aria-label={tx('Číslo stolu', 'Table number')} placeholder={tx('Číslo', 'No.')} value={table.table_number} onChange={(e) => setTable({ ...table, table_number: Number(e.target.value) })} />
                <input className={input} placeholder={tx('Označení (např. Děkanát)', 'Label')} value={table.label} onChange={(e) => setTable({ ...table, label: e.target.value })} />
                <input className={input} type="number" min={1} max={40} aria-label={tx('Kapacita', 'Capacity')} value={table.capacity} onChange={(e) => setTable({ ...table, capacity: Number(e.target.value) })} />
                <select className={input} aria-label={tx('Zóna', 'Zone')} value={table.zone} onChange={(e) => setTable({ ...table, zone: e.target.value as Zone })}>{ZONES.map((z) => <option key={z} value={z}>{zoneLabel[z]}</option>)}</select>
                <label className="text-xs font-bold text-stone-500">X % <input className={`${input} w-full`} type="number" min={0} max={100} value={table.pos_x} onChange={(e) => setTable({ ...table, pos_x: Number(e.target.value) })} /></label>
                <label className="text-xs font-bold text-stone-500">Y % <input className={`${input} w-full`} type="number" min={0} max={100} value={table.pos_y} onChange={(e) => setTable({ ...table, pos_y: Number(e.target.value) })} /></label>
                <select className={input} aria-label={tx('Stav', 'Status')} value={table.status} onChange={(e) => setTable({ ...table, status: e.target.value })}>
                  <option value="available">{tx('Volný', 'Available')}</option><option value="reserved">{tx('Rezervovaný', 'Reserved')}</option><option value="blocked">{tx('Blokovaný', 'Blocked')}</option>
                </select>
                <span className="flex gap-2">
                  <button className={btn} disabled={busy} onClick={async () => { if (await call({ action: 'table_save', ...table, id: table.id || undefined })) setTable({ ...EMPTY_TABLE, table_number: Math.max(0, ...d.tables.map((t) => t.table_number)) + 1 }); }}>{table.id ? tx('Uložit', 'Save') : tx('Přidat stůl', 'Add table')}</button>
                  {table.id ? <button className={btn} disabled={busy} onClick={async () => { if (window.confirm(tx('Smazat stůl včetně usazení?', 'Delete table and its seating?')) && (await call({ action: 'table_delete', id: table.id }))) setTable(EMPTY_TABLE); }}>{tx('Smazat', 'Delete')}</button> : null}
                  {table.id ? <button className={btn} onClick={() => setTable(EMPTY_TABLE)}>{tx('Zrušit', 'Cancel')}</button> : null}
                </span>
              </div>
            ) : null}
          </AdminPanel>

          <AdminPanel className="p-6 space-y-3">
            <h3 className={h3}>{tx('Rezervace stolů', 'Table bookings')} ({d.bookings.filter((b) => b.status === 'pending').length} {tx('čeká', 'pending')})</h3>
            <ul className="divide-y divide-stone-100 text-sm">
              {d.bookings.map((b) => (
                <li key={b.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0">
                    <b>{b.group_name}</b> · {b.seats_requested} {tx('míst', 'seats')}{b.whole_table ? ` · ${tx('celý stůl', 'whole table')}` : ''} · {b.status}
                    <span className="block text-xs text-stone-500">{b.contact_name} · <a className="underline" href={`mailto:${b.contact_email}`}>{b.contact_email}</a>{b.note ? ` · ${b.note}` : ''}</span>
                  </span>
                  {!readOnly && b.status === 'pending' ? (
                    <span className="flex flex-wrap gap-2">
                      <select className={input} aria-label={tx('Stůl', 'Table')} value={bookingTable[b.id] ?? b.table_id ?? ''} onChange={(e) => setBookingTable({ ...bookingTable, [b.id]: e.target.value })}>
                        <option value="">{tx('— bez stolu —', '— no table —')}</option>{tableOpts}
                      </select>
                      <button className={btn} disabled={busy} onClick={() => call({ action: 'booking_decide', id: b.id, status: 'confirmed', table_id: bookingTable[b.id] ?? b.table_id ?? null }, tx('Potvrzeno, hosté založeni.', 'Confirmed, guests created.'))}>{tx('Potvrdit', 'Confirm')}</button>
                      <button className={btn} disabled={busy} onClick={() => call({ action: 'booking_decide', id: b.id, status: 'rejected' })}>{tx('Zamítnout', 'Reject')}</button>
                    </span>
                  ) : null}
                </li>
              ))}
              {!d.bookings.length ? <li className="py-2 text-stone-500">{tx('Žádné rezervace.', 'No bookings.')}</li> : null}
            </ul>
          </AdminPanel>

          <AdminPanel className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={h3}>{tx('Seznam hostů a VIP', 'Guest & VIP list')}</h3>
              <span className="text-xs font-bold text-stone-500">{tx('Odbaveno', 'Checked in')} {stats.checked}/{stats.total} · VIP {stats.vip} · {tx('usazeno', 'seated')} {stats.seated}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="relative flex-1 min-w-48">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden="true" />
                <input className={`${input} w-full pl-8`} type="search" placeholder={tx('Hledat jméno, e-mail, skupinu, stůl…', 'Search name, email, group, table…')} aria-label={tx('Hledat hosta', 'Search guest')} value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <button className={`${btn} ${vipOnly ? '!bg-amber-500 !text-white' : ''}`} aria-pressed={vipOnly} onClick={() => setVipOnly(!vipOnly)}><Crown size={12} /> {tx('Jen VIP', 'VIP only')}</button>
              <button className={btn} onClick={() => authDownload(`/api/admin/ball?event=${eventId}&format=csv`, `hoste-${eventId.slice(0, 8)}.csv`).catch((e) => showToast(String(e?.message || e), 'error'))}><Download size={12} /> CSV</button>
            </div>
            <ul className="divide-y divide-stone-100 text-sm">
              {guests.slice(0, 300).map((g) => (
                <li key={g.id} className={`py-2 flex flex-wrap items-center justify-between gap-2 ${g.checked_in_at ? 'bg-green-50' : ''}`}>
                  <span className="min-w-0">
                    {g.is_vip ? <Crown size={12} className="inline mr-1 text-amber-500" aria-label="VIP" /> : null}
                    <b>{g.guest_name}</b>{g.group_name ? ` · ${g.group_name}` : ''}
                    <span className="block text-xs text-stone-500">
                      {g.table_number != null ? `${tx('Stůl', 'Table')} ${g.table_number} / ${tx('místo', 'seat')} ${g.seat_number}` : tx('bez místa', 'no seat')}
                      {g.vip_note ? ` · ${g.vip_note}` : ''}{g.guest_email ? ` · ${g.guest_email}` : ''}
                    </span>
                  </span>
                  {!readOnly ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <button className={`${btn} ${g.checked_in_at ? '!bg-green-600 !text-white' : ''}`} disabled={busy} aria-pressed={!!g.checked_in_at} onClick={() => call({ action: 'guest_checkin', id: g.id, checked_in: !g.checked_in_at })}>
                        <CheckCircle2 size={12} /> {g.checked_in_at ? new Date(g.checked_in_at).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : tx('Odbavit', 'Check in')}
                      </button>
                      <select className={input} aria-label={tx('Usadit ke stolu', 'Seat at table')} value={g.table_id || ''} disabled={busy}
                        onChange={(e) => (e.target.value ? call({ action: 'seat_assign', id: g.id, table_id: e.target.value }) : call({ action: 'seat_clear', id: g.id }))}>
                        <option value="">{tx('— bez stolu —', '— no table —')}</option>{tableOpts}
                      </select>
                      <button className={btn} onClick={() => setGuest({ id: g.id, guest_name: g.guest_name, guest_email: g.guest_email || '', group_name: g.group_name || '', is_vip: g.is_vip, vip_note: g.vip_note || '' })}>{tx('Upravit', 'Edit')}</button>
                      <button className={btn} disabled={busy} onClick={() => { if (window.confirm(tx('Smazat hosta?', 'Delete guest?'))) call({ action: 'guest_delete', id: g.id }); }}>{tx('Smazat', 'Delete')}</button>
                    </span>
                  ) : g.checked_in_at ? <CheckCircle2 size={14} className="text-green-600" aria-label={tx('Odbaven', 'Checked in')} /> : null}
                </li>
              ))}
              {!guests.length ? <li className="py-2 text-stone-500">{tx('Nikdo neodpovídá filtru.', 'No guests match.')}</li> : null}
            </ul>
            {!readOnly ? (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <p className="text-xs font-black uppercase tracking-widest text-stone-500">{guest.id ? tx('Upravit hosta', 'Edit guest') : tx('Přidat hosta', 'Add guest')}</p>
                  <input className={`${input} w-full`} placeholder={tx('Jméno', 'Name')} value={guest.guest_name} onChange={(e) => setGuest({ ...guest, guest_name: e.target.value })} />
                  <input className={`${input} w-full`} placeholder="E-mail" value={guest.guest_email} onChange={(e) => setGuest({ ...guest, guest_email: e.target.value })} />
                  <input className={`${input} w-full`} placeholder={tx('Skupina', 'Group')} list="ball-groups" value={guest.group_name} onChange={(e) => setGuest({ ...guest, group_name: e.target.value })} />
                  <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={guest.is_vip} onChange={(e) => setGuest({ ...guest, is_vip: e.target.checked })} /> VIP</label>
                  {guest.is_vip ? <input className={`${input} w-full`} placeholder={tx('Poznámka VIP (proslov, doprovod…)', 'VIP note')} value={guest.vip_note} onChange={(e) => setGuest({ ...guest, vip_note: e.target.value })} /> : null}
                  <span className="flex gap-2">
                    <button className={btn} disabled={busy || !guest.guest_name.trim()} onClick={async () => { if (await call({ action: 'guest_save', ...guest, id: guest.id || undefined })) setGuest(EMPTY_GUEST); }}>{guest.id ? tx('Uložit', 'Save') : tx('Přidat', 'Add')}</button>
                    {guest.id ? <button className={btn} onClick={() => setGuest(EMPTY_GUEST)}>{tx('Zrušit', 'Cancel')}</button> : null}
                  </span>
                  <datalist id="ball-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-black uppercase tracking-widest text-stone-500">{tx('Hromadný import', 'Bulk import')}</p>
                  <textarea className={`${input} w-full`} rows={4} placeholder={tx('Jméno; e-mail; skupina; VIP — jeden host na řádek', 'Name; email; group; VIP — one guest per line')} value={bulk} onChange={(e) => setBulk(e.target.value)} />
                  <button className={btn} disabled={busy || !bulk.trim()} onClick={async () => { const r = await call({ action: 'guest_import', lines: bulk }); if (r) { setBulk(''); showToast(`${tx('Importováno', 'Imported')}: ${r.imported}`, 'success'); } }}>{tx('Importovat', 'Import')}</button>
                  <p className="text-xs font-black uppercase tracking-widest text-stone-500 pt-2">{tx('Usadit skupinu ke stolu', 'Seat a group at a table')}</p>
                  <span className="flex flex-wrap gap-2">
                    <select className={input} aria-label={tx('Skupina', 'Group')} value={grp.group_name} onChange={(e) => setGrp({ ...grp, group_name: e.target.value })}><option value="">{tx('— skupina —', '— group —')}</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}</select>
                    <select className={input} aria-label={tx('Stůl', 'Table')} value={grp.table_id} onChange={(e) => setGrp({ ...grp, table_id: e.target.value })}><option value="">{tx('— stůl —', '— table —')}</option>{tableOpts}</select>
                    <button className={btn} disabled={busy || !grp.group_name || !grp.table_id} onClick={async () => { const r = await call({ action: 'group_assign', ...grp }); if (r) showToast(`${tx('Usazeno', 'Seated')}: ${r.seated}`, 'success'); }}>{tx('Usadit', 'Seat')}</button>
                  </span>
                </div>
              </div>
            ) : null}
          </AdminPanel>
        </>
      ) : null}
    </div>
  );
}
