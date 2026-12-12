'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useDictionary } from '@/app/context/DictionaryContext';

type Table = { id: string; table_number: number; label: string | null; capacity: number; zone: 'main_hall' | 'balcony' | 'vip'; pos_x: number; pos_y: number; status: string; occupied: number; free: number };
const ZONES = ['main_hall', 'balcony', 'vip'] as const;
const card = 'rounded-2xl border-2 border-black p-4';
const inp = 'w-full rounded-xl border-2 border-black px-4 py-3 text-base font-bold outline-none focus:ring-2 focus:ring-green-500';
const btn = 'rounded-xl border-2 border-black bg-black px-5 py-3 text-sm font-black uppercase tracking-widest text-white active:scale-95 disabled:opacity-50';
const EMPTY = { group_name: '', contact_name: '', contact_email: '', seats_requested: 2, whole_table: false, note: '' };

export default function SeatingClient({ eventId }: { eventId: string }) {
  const t = useDictionary().ballSeating;
  const [data, setData] = useState<{ enabled: boolean; tables: Table[] } | null>(null);
  const [selected, setSelected] = useState<Table | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/events/seating?event=${eventId}`, { cache: 'no-store' });
      if (r.ok) setData(await r.json());
    } catch { /* ignore */ }
  }, [eventId]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <p role="status" className="text-sm text-stone-500">…</p>;
  if (!data.enabled) return <p className={`${card} font-bold`}>{t.disabled}</p>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch('/api/events/seating', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: eventId, ...form, table_id: selected?.id || null }) });
      if (r.ok) {
        setForm(EMPTY);
        setMsg({ ok: true, text: t.sent });
      } else setMsg({ ok: false, text: r.status === 429 ? t.tooMany : t.error });
    } catch {
      setMsg({ ok: false, text: t.error });
    } finally {
      setBusy(false);
    }
  };
  const zoneLabel: Record<string, string> = { main_hall: t.zoneMainHall, balcony: t.zoneBalcony, vip: t.zoneVip };
  const totalFree = data.tables.reduce((s, x) => s + x.free, 0);

  return (
    <div className="space-y-8">
      <p className="text-sm font-bold">{t.freeSeats}: {totalFree}</p>
      <div className="flex flex-wrap gap-4 text-xs font-bold" aria-hidden="true">
        <span className="flex items-center gap-2"><span className="h-4 w-4 rounded-full border-2 border-black bg-green-400" /> {t.legendFree}</span>
        <span className="flex items-center gap-2"><span className="h-4 w-4 rounded-full border-2 border-black bg-amber-300" /> {t.legendPartial}</span>
        <span className="flex items-center gap-2"><span className="h-4 w-4 rounded-full border-2 border-black bg-stone-300" /> {t.legendFull}</span>
      </div>
      {ZONES.map((z) => {
        const rows = data.tables.filter((x) => x.zone === z);
        if (!rows.length) return null;
        return (
          <section key={z} className="space-y-2" aria-label={zoneLabel[z]}>
            <h2 className="text-lg font-black uppercase tracking-widest">{zoneLabel[z]}</h2>
            <div className="relative hidden aspect-[16/9] w-full rounded-2xl border-2 border-black bg-stone-50 sm:block">
              {rows.map((x) => {
                const color = x.free === 0 ? 'bg-stone-300' : x.occupied > 0 ? 'bg-amber-300' : 'bg-green-400';
                return (
                  <button key={x.id} type="button" disabled={x.free === 0} onClick={() => setSelected(x)} aria-pressed={selected?.id === x.id}
                    aria-label={`${t.table} ${x.table_number}${x.label ? ` – ${x.label}` : ''}: ${x.free}/${x.capacity} ${t.free}`}
                    style={{ left: `${Math.min(92, x.pos_x)}%`, top: `${Math.min(85, x.pos_y)}%` }}
                    className={`absolute flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 border-black text-xs font-black ${color} ${selected?.id === x.id ? 'ring-4 ring-black ring-offset-2' : ''} disabled:cursor-not-allowed`}>
                    <span>{x.table_number}</span>
                    <span className="text-[10px]">{x.free}/{x.capacity}</span>
                  </button>
                );
              })}
            </div>
            <ul className="grid grid-cols-2 gap-2 sm:hidden">
              {rows.map((x) => (
                <li key={x.id}>
                  <button type="button" disabled={x.free === 0} onClick={() => setSelected(x)} aria-pressed={selected?.id === x.id} className={`${card} w-full text-left disabled:opacity-50 ${selected?.id === x.id ? 'bg-black text-white' : ''}`}>
                    <b>{t.table} {x.table_number}</b>{x.label ? ` · ${x.label}` : ''}<br /><span className="text-xs">{x.free}/{x.capacity} {t.free}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {!data.tables.length ? <p className="text-sm text-stone-500">{t.empty}</p> : null}

      <form onSubmit={submit} className={`${card} space-y-3`}>
        <h2 className="text-lg font-black">{t.requestTitle}</h2>
        <p className="text-sm text-stone-600">{selected ? `${t.selectedTable}: ${selected.table_number}${selected.label ? ` (${selected.label})` : ''}` : t.noTableSelected}</p>
        <input className={inp} required maxLength={80} placeholder={t.groupName} aria-label={t.groupName} value={form.group_name} onChange={(e) => setForm({ ...form, group_name: e.target.value })} />
        <input className={inp} required maxLength={80} placeholder={t.contactName} aria-label={t.contactName} autoComplete="name" value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} />
        <input className={inp} required type="email" maxLength={160} placeholder={t.contactEmail} aria-label={t.contactEmail} autoComplete="email" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} />
        <label className="block text-xs font-black uppercase tracking-widest" htmlFor="seats-n">{t.seatsRequested}</label>
        <input id="seats-n" className={inp} type="number" min={1} max={40} required value={form.seats_requested} onChange={(e) => setForm({ ...form, seats_requested: Number(e.target.value) })} />
        <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={form.whole_table} onChange={(e) => setForm({ ...form, whole_table: e.target.checked })} /> {t.wholeTable}</label>
        <textarea className={inp} rows={2} maxLength={500} placeholder={t.note} aria-label={t.note} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        <button className={btn} disabled={busy}>{t.submit}</button>
        {msg ? <p role="status" className={`text-sm font-bold ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p> : null}
      </form>
    </div>
  );
}
