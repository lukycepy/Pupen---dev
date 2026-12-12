'use client';

import React, { useMemo, useRef, useState } from 'react';
import { useDictionary } from '@/app/context/DictionaryContext';

export type CloakroomRow = { id: string; ticket_number: number; holder_name: string | null; status: string; created_at: string; checked_in_at: string | null; returned_at: string | null };

const btn = 'inline-flex items-center rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const btnPrimary = 'inline-flex items-center rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-green-200 bg-green-600 text-white hover:bg-green-700 disabled:opacity-50';
const input = 'bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';

/** Rychlé odbavení šatny: sken QR / zadání čísla → přijmout / vydat. */
export default function CloakroomPanel({ lang, eventId, enabled, rows, readOnly, busy, call }: {
  lang: string; eventId: string; enabled: boolean; rows: CloakroomRow[]; readOnly?: boolean; busy: boolean;
  call: (payload: Record<string, unknown>) => Promise<Record<string, unknown> | void>;
}) {
  const t = useDictionary().cloakroom.admin;
  const [scan, setScan] = useState('');
  const [holder, setHolder] = useState('');
  const [msg, setMsg] = useState('');
  const [filter, setFilter] = useState<'stored' | 'all'>('stored');
  const scanRef = useRef<HTMLInputElement | null>(null);
  const counts = useMemo(() => ({
    stored: rows.filter((r) => r.status === 'stored').length,
    returned: rows.filter((r) => r.status === 'returned').length,
    issued: rows.filter((r) => r.status === 'issued').length,
  }), [rows]);
  const label = (s: string) => (s === 'stored' ? t.stored : s === 'returned' ? t.returned : s === 'cancelled' ? t.cancelled : t.issued);
  const shown = filter === 'stored' ? rows.filter((r) => r.status === 'stored') : rows;

  const set = async (status: string, target: Record<string, unknown>) => {
    setMsg('');
    try {
      const r = (await call({ action: 'cloakroom_set', status, ...target })) as { ticket_number?: number } | undefined;
      setMsg(`${t.done}: #${r?.ticket_number ?? ''} → ${label(status)}`);
      setScan('');
      scanRef.current?.focus();
    } catch {
      setMsg(t.notFound);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="text-xs font-bold text-stone-500">
          {t.counts.replace('{stored}', String(counts.stored)).replace('{returned}', String(counts.returned)).replace('{issued}', String(counts.issued))}
        </div>
        <span className="flex gap-2">
          {!readOnly ? <button className={btn} disabled={busy} onClick={() => call({ action: 'cloakroom_toggle', enabled: !enabled }).catch(() => {})}>{enabled ? t.disable : t.enable}</button> : null}
          <a className={btn} href={`/${lang}/akce/${eventId}/satna`} target="_blank" rel="noopener noreferrer">{t.publicPage}</a>
        </span>
      </div>
      {!readOnly ? (
        <>
          <form className="grid grid-cols-1 md:grid-cols-[1fr_auto_auto] gap-2" onSubmit={(e) => { e.preventDefault(); if (scan.trim()) set('stored', { scan }); }}>
            <input ref={scanRef} className={input} placeholder={t.scanPlaceholder} value={scan} onChange={(e) => setScan(e.target.value)} aria-label={t.scanPlaceholder} autoComplete="off" />
            <button type="submit" className={btnPrimary} disabled={busy || !scan.trim()}>{t.accept}</button>
            <button type="button" className={btn} disabled={busy || !scan.trim()} onClick={() => set('returned', { scan })}>{t.handOut}</button>
          </form>
          <form className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-2" onSubmit={async (e) => {
            e.preventDefault();
            try {
              const r = (await call({ action: 'cloakroom_issue', holder_name: holder })) as { ticket_number?: number } | undefined;
              setMsg(`${t.issuedAtDesk}: #${r?.ticket_number ?? ''}`);
              setHolder('');
            } catch {}
          }}>
            <input className={input} placeholder={t.holderPlaceholder} value={holder} onChange={(e) => setHolder(e.target.value)} aria-label={t.holderPlaceholder} />
            <button className={btn} disabled={busy}>{t.issueAtDesk}</button>
          </form>
          {msg ? <div role="status" className="text-sm font-bold text-stone-700">{msg}</div> : null}
        </>
      ) : null}
      <div className="flex gap-2">
        <button className={filter === 'stored' ? btnPrimary : btn} onClick={() => setFilter('stored')}>{t.filterStored}</button>
        <button className={filter === 'all' ? btnPrimary : btn} onClick={() => setFilter('all')}>{t.filterAll}</button>
      </div>
      <ul className="divide-y divide-stone-100 text-sm max-h-96 overflow-auto">
        {shown.map((r) => (
          <li key={r.id} className="py-2 flex items-center justify-between gap-3">
            <span><b className="text-lg">#{r.ticket_number}</b>{r.holder_name ? ` · ${r.holder_name}` : ''} · {label(r.status)}</span>
            {!readOnly ? (
              <span className="flex gap-2">
                {r.status !== 'stored' && r.status !== 'returned' ? <button className={btn} disabled={busy} onClick={() => set('stored', { id: r.id })}>{t.accept}</button> : null}
                {r.status === 'stored' ? <button className={btnPrimary} disabled={busy} onClick={() => set('returned', { id: r.id })}>{t.handOut}</button> : null}
                {r.status === 'returned' ? <button className={btn} disabled={busy} onClick={() => set('stored', { id: r.id })}>{t.undo}</button> : null}
              </span>
            ) : null}
          </li>
        ))}
        {!shown.length ? <li className="py-2 text-stone-500">{t.empty}</li> : null}
      </ul>
    </div>
  );
}
