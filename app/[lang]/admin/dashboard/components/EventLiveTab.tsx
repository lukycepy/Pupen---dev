'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import AdminModuleHeader from './ui/AdminModuleHeader';
import AdminPanel from './ui/AdminPanel';
import SponsorsTab, { type SponsorRow } from './SponsorsTab';
import CloakroomPanel, { type CloakroomRow } from './CloakroomPanel';
import EventQuestionsPanel from './EventQuestionsPanel';

type Sch = { id: string; starts_at: string; ends_at: string | null; title_cs: string; title_en: string | null; stage: string | null; description: string | null; sort_order: number };
type Prize = { id: string; prize_name: string; donor: string | null; winning_ticket_number: string | null; status: string; sort_order: number };
type Photo = { id: string; image_url: string; caption: string | null; author_nick: string | null; status: string };
type Data = { wall_enabled: boolean; schedule: Sch[]; prizes: Prize[]; sponsors: SponsorRow[]; photos: Photo[]; cloakroom_enabled?: boolean; cloakroom?: CloakroomRow[] };

const btn = 'inline-flex items-center rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const input = 'bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-green-500';
const EMPTY_SCH = { starts_at: '', ends_at: '', title_cs: '', title_en: '', stage: '', description: '', sort_order: 0 };
const EMPTY_PRIZE = { prize_name: '', donor: '', winning_ticket_number: '', status: 'pending', sort_order: 0 };
const toLocalInput = (iso: string | null) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Prague' }).slice(0, 16).replace(' ', 'T') : '');

export default function EventLiveTab({ lang, readOnly }: { lang: string; readOnly?: boolean }) {
  const tx = (cs: string, e: string) => (lang === 'en' ? e : cs);
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [eventId, setEventId] = useState('');
  const [sch, setSch] = useState<Record<string, any>>(EMPTY_SCH);
  const [prize, setPrize] = useState<Record<string, any>>(EMPTY_PRIZE);
  const [busy, setBusy] = useState(false);
  const evs = useQuery({ queryKey: ['admin_event_live_events'], queryFn: () => authJson<{ events: { id: string; title: string; date: string }[] }>('/api/admin/event-live') });
  const q = useQuery({ queryKey: ['admin_event_live', eventId], enabled: !!eventId, queryFn: () => authJson<Data>(`/api/admin/event-live?event=${eventId}`) });
  const d = q.data;

  const call = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await authJson<Record<string, unknown>>('/api/admin/event-live', { method: 'POST', json: { event_id: eventId, ...payload } });
      await qc.invalidateQueries({ queryKey: ['admin_event_live', eventId] });
      return res;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
      throw e;
    } finally {
      setBusy(false);
    }
  };
  const safe = (p: Promise<unknown>) => p.then(() => {}, () => {});
  const h3 = 'text-xs font-black uppercase tracking-widest';
  const pending = (d?.photos || []).filter((p) => p.status === 'pending');

  return (
    <div className="space-y-6">
      <AdminModuleHeader title={tx('Živé akce', 'Live events')} description={tx('Harmonogram, dotazy z publika, tombola, šatna, sponzoři a fotostěna pro vybranou akci. Zasedací pořádek a hosty plesu spravuje sekce Ples.', 'Schedule, audience Q&A, raffle, cloakroom, sponsors and photo wall for the selected event. Ball seating and guests live in the Ball section.')} />
      <select className={`${input} w-full`} value={eventId} onChange={(e) => setEventId(e.target.value)} aria-label={tx('Akce', 'Event')}>
        <option value="">{tx('— vyberte akci —', '— select event —')}</option>
        {(evs.data?.events || []).map((e) => <option key={e.id} value={e.id}>{e.title} ({new Date(e.date).toLocaleDateString('cs-CZ')})</option>)}
      </select>
      {eventId && q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : null}
      {eventId && d ? (
        <>
          <AdminPanel className="p-6 space-y-3">
            <h3 className={h3}>{tx('Harmonogram', 'Schedule')}</h3>
            <ul className="divide-y divide-stone-100 text-sm">
              {d.schedule.map((r) => (
                <li key={r.id} className="py-2 flex items-center justify-between gap-3">
                  <span>{new Date(r.starts_at).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })} · <b>{r.title_cs}</b>{r.stage ? ` · ${r.stage}` : ''}</span>
                  {!readOnly ? <span className="flex gap-2"><button className={btn} onClick={() => setSch({ ...r, starts_at: toLocalInput(r.starts_at), ends_at: toLocalInput(r.ends_at), title_en: r.title_en || '', stage: r.stage || '', description: r.description || '' })}>{tx('Upravit', 'Edit')}</button><button className={btn} disabled={busy} onClick={() => safe(call({ action: 'schedule_delete', id: r.id }))}>{tx('Smazat', 'Delete')}</button></span> : null}
                </li>
              ))}
            </ul>
            {!readOnly ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <input className={input} type="datetime-local" aria-label="Od" value={sch.starts_at} onChange={(e) => setSch({ ...sch, starts_at: e.target.value })} />
                <input className={input} type="datetime-local" aria-label="Do" value={sch.ends_at} onChange={(e) => setSch({ ...sch, ends_at: e.target.value })} />
                <input className={input} placeholder="Název CS" value={sch.title_cs} onChange={(e) => setSch({ ...sch, title_cs: e.target.value })} />
                <input className={input} placeholder="Title EN" value={sch.title_en} onChange={(e) => setSch({ ...sch, title_en: e.target.value })} />
                <input className={input} placeholder={tx('Sál / stage', 'Stage')} value={sch.stage} onChange={(e) => setSch({ ...sch, stage: e.target.value })} />
                <input className={input} type="number" placeholder={tx('Pořadí', 'Order')} value={sch.sort_order} onChange={(e) => setSch({ ...sch, sort_order: e.target.value })} />
                <input className={`${input} md:col-span-2`} placeholder={tx('Popis / účinkující', 'Description / performers')} value={sch.description} onChange={(e) => setSch({ ...sch, description: e.target.value })} />
                <button className={btn} disabled={busy} onClick={() => safe(call({ action: 'schedule_save', ...sch, starts_at: sch.starts_at, ends_at: sch.ends_at }).then(() => setSch(EMPTY_SCH)))}>{sch.id ? tx('Uložit', 'Save') : tx('Přidat', 'Add')}</button>
              </div>
            ) : null}
          </AdminPanel>

          <AdminPanel className="p-6 space-y-3">
            <h3 className={h3}>{tx('Dotazy z publika', 'Audience questions')}</h3>
            <EventQuestionsPanel lang={lang} eventId={eventId} readOnly={readOnly} />
          </AdminPanel>

          <AdminPanel className="p-6 space-y-3">
            <h3 className={h3}>{tx('Tombola', 'Raffle')}</h3>
            <ul className="divide-y divide-stone-100 text-sm">
              {d.prizes.map((p) => (
                <li key={p.id} className="py-2 flex items-center justify-between gap-3 flex-wrap">
                  <span><b>{p.prize_name}</b>{p.donor ? ` · ${p.donor}` : ''} · {p.status}</span>
                  {!readOnly ? (
                    <span className="flex gap-2 items-center">
                      <input className={`${input} w-28`} placeholder={tx('Č. lístku', 'Ticket #')} defaultValue={p.winning_ticket_number || ''}
                        onBlur={(e) => { if (e.target.value.trim() !== (p.winning_ticket_number || '')) safe(call({ action: 'prize_save', id: p.id, prize_name: p.prize_name, donor: p.donor, sort_order: p.sort_order, winning_ticket_number: e.target.value, status: 'pending' })); }} />
                      {p.status === 'drawn' ? <button className={btn} disabled={busy} onClick={() => safe(call({ action: 'prize_save', ...p, status: 'claimed' }))}>{tx('Vyzvednuto', 'Claimed')}</button> : null}
                      {p.status === 'claimed' ? <button className={btn} disabled={busy} onClick={() => safe(call({ action: 'prize_save', ...p, status: 'drawn' }))}>{tx('Zpět', 'Undo')}</button> : null}
                      <button className={btn} onClick={() => setPrize({ ...p, donor: p.donor || '', winning_ticket_number: p.winning_ticket_number || '' })}>{tx('Upravit', 'Edit')}</button>
                      <button className={btn} disabled={busy} onClick={() => safe(call({ action: 'prize_delete', id: p.id }))}>{tx('Smazat', 'Delete')}</button>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            {!readOnly ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <input className={input} placeholder={tx('Cena', 'Prize')} value={prize.prize_name} onChange={(e) => setPrize({ ...prize, prize_name: e.target.value })} />
                <input className={input} placeholder={tx('Dárce / sponzor', 'Donor')} value={prize.donor} onChange={(e) => setPrize({ ...prize, donor: e.target.value })} />
                <input className={input} placeholder={tx('Výherní číslo (po losování)', 'Winning number (after draw)')} value={prize.winning_ticket_number} onChange={(e) => setPrize({ ...prize, winning_ticket_number: e.target.value })} />
                <input className={input} type="number" placeholder={tx('Pořadí', 'Order')} value={prize.sort_order} onChange={(e) => setPrize({ ...prize, sort_order: e.target.value })} />
                <button className={btn} disabled={busy} onClick={() => safe(call({ action: 'prize_save', ...prize }).then(() => setPrize(EMPTY_PRIZE)))}>{prize.id ? tx('Uložit', 'Save') : tx('Přidat', 'Add')}</button>
              </div>
            ) : null}
          </AdminPanel>

          <AdminPanel className="p-6 space-y-3">
            <h3 className={h3}>{tx('Šatna', 'Cloakroom')}</h3>
            <CloakroomPanel lang={lang} eventId={eventId} enabled={!!d.cloakroom_enabled} rows={d.cloakroom || []} readOnly={readOnly} busy={busy} call={call} />
          </AdminPanel>

          <AdminPanel className="p-6 space-y-3">
            <h3 className={h3}>{tx('Sponzoři akce', 'Event sponsors')}</h3>
            <SponsorsTab rows={d.sponsors} readOnly={readOnly} busy={busy} tx={tx}
              onSave={(row) => safe(call({ action: 'sponsor_save', ...row }))} onDelete={(id) => safe(call({ action: 'sponsor_delete', id }))} />
          </AdminPanel>

          <AdminPanel className="p-6 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className={h3}>{tx('Fotostěna', 'Photo wall')} ({pending.length} {tx('čeká', 'pending')})</h3>
              <span className="flex gap-2">
                {!readOnly ? <button className={btn} disabled={busy} onClick={() => safe(call({ action: 'wall_toggle', enabled: !d.wall_enabled }))}>{d.wall_enabled ? tx('Vypnout nahrávání', 'Disable uploads') : tx('Zapnout nahrávání', 'Enable uploads')}</button> : null}
                <a className={btn} href={`/${lang}/akce/${eventId}/live`} target="_blank" rel="noopener noreferrer">{tx('Projekční režim', 'Projector mode')}</a>
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {pending.map((p) => (
                <div key={p.id} className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.image_url} alt={p.caption || ''} className="h-32 w-full rounded-xl object-cover" loading="lazy" />
                  <div className="text-xs text-stone-500 truncate">{p.caption}{p.author_nick ? ` — ${p.author_nick}` : ''}</div>
                  {!readOnly ? <div className="flex gap-1"><button className={btn} disabled={busy} onClick={() => safe(call({ action: 'photo_moderate', id: p.id, status: 'approved' }))}>{tx('Schválit', 'Approve')}</button><button className={btn} disabled={busy} onClick={() => safe(call({ action: 'photo_moderate', id: p.id, status: 'rejected' }))}>{tx('Zamítnout', 'Reject')}</button></div> : null}
                </div>
              ))}
              {!pending.length ? <p className="text-sm text-stone-500 col-span-full">{tx('Fronta je prázdná.', 'Queue is empty.')} ({d.photos.filter((p) => p.status === 'approved').length} {tx('schváleno', 'approved')})</p> : null}
            </div>
          </AdminPanel>
        </>
      ) : null}
    </div>
  );
}
