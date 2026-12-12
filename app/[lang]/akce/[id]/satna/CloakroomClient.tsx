'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { useDictionary } from '@/app/context/DictionaryContext';

type Ticket = { number: number; token: string; status: string; event_id: string; created_at: string };
type Stored = Ticket & { qr?: string };

const QR_PREFIX = 'PUPEN-SATNA:';
const storageKey = (eventId: string) => `pupen_cloakroom_v1:${eventId}`;
const card = 'rounded-2xl border-2 border-black p-5';
const btn = 'rounded-xl border-2 border-black bg-black px-5 py-3 text-sm font-black uppercase tracking-widest text-white active:scale-95 disabled:opacity-50';
const inp = 'w-full rounded-xl border-2 border-black px-4 py-3 text-base font-bold outline-none focus:ring-2 focus:ring-green-500';

function readStored(eventId: string): Stored | null {
  try {
    const raw = localStorage.getItem(storageKey(eventId));
    const v = raw ? (JSON.parse(raw) as Stored) : null;
    return v && typeof v.token === 'string' && Number.isFinite(v.number) ? v : null;
  } catch {
    return null;
  }
}

export default function CloakroomClient({ eventId, enabled }: { eventId: string; enabled: boolean }) {
  const t = useDictionary().cloakroom;
  const [ticket, setTicket] = useState<Stored | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [online, setOnline] = useState(true);

  const persist = useCallback(async (tk: Ticket) => {
    let qr = '';
    try {
      const { default: QRCode } = await import('qrcode');
      qr = await QRCode.toDataURL(`${QR_PREFIX}${tk.token}`, { margin: 1, width: 480 });
    } catch {}
    const next: Stored = { ...tk, qr: qr || readStored(eventId)?.qr };
    try { localStorage.setItem(storageKey(eventId), JSON.stringify(next)); } catch {}
    setTicket(next);
  }, [eventId]);

  // Načtení uloženého lístku (funguje i offline) a obnovení stavu ze serveru.
  useEffect(() => {
    const s = readStored(eventId);
    setTicket(s);
    setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    if (s) {
      fetch(`/api/events/cloakroom?token=${encodeURIComponent(s.token)}`, { cache: 'no-store' })
        .then(async (r) => {
          if (r.status === 404) {
            localStorage.removeItem(storageKey(eventId));
            setTicket(null);
            return;
          }
          const d = await r.json().catch(() => null);
          if (d?.ticket) await persist(d.ticket);
        })
        .catch(() => {});
    }
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [eventId, persist]);

  const issue = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/events/cloakroom', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: eventId, name }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d?.ticket) {
        setError(d?.error === 'TOO_MANY' ? t.errorTooMany : d?.error === 'CLOAKROOM_DISABLED' ? t.disabled : t.error);
        return;
      }
      await persist(d.ticket);
    } catch {
      setError(t.error);
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = (s: string) => (s === 'stored' ? t.statusStored : s === 'returned' ? t.statusReturned : s === 'cancelled' ? t.statusCancelled : t.statusIssued);

  if (ticket) {
    return (
      <div className="space-y-4">
        {!online ? <div role="status" className="rounded-xl bg-amber-100 border-2 border-amber-400 px-4 py-2 text-xs font-black uppercase tracking-widest text-amber-900">{t.offline}</div> : null}
        <div className={`${card} text-center space-y-3`}>
          <div className="text-xs font-black uppercase tracking-widest text-stone-500">{t.number}</div>
          <div className="text-7xl font-black tracking-tighter">{ticket.number}</div>
          {ticket.qr ? (
            <Image src={ticket.qr} alt={t.qrAlt} width={240} height={240} unoptimized className="mx-auto w-60 h-60 rounded-xl border border-stone-200 bg-white p-2" />
          ) : null}
          <div className={`inline-block rounded-xl px-4 py-2 text-xs font-black uppercase tracking-widest ${ticket.status === 'stored' ? 'bg-green-600 text-white' : ticket.status === 'returned' ? 'bg-stone-200 text-stone-700' : 'bg-stone-100 text-stone-800'}`}>
            {statusLabel(ticket.status)}
          </div>
          <p className="text-sm font-medium text-stone-600">{t.howTo}</p>
        </div>
      </div>
    );
  }

  if (!enabled) return <div className={`${card} font-bold`}>{t.disabled}</div>;

  return (
    <form onSubmit={issue} className="space-y-3">
      <label className="block text-xs font-black uppercase tracking-widest" htmlFor="cloak-name">{t.nameLabel}</label>
      <input id="cloak-name" className={inp} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
      <button className={btn} disabled={busy}>{busy ? t.issuing : t.issue}</button>
      {error ? <div role="alert" className={`${card} font-bold`}>{error}</div> : null}
    </form>
  );
}
