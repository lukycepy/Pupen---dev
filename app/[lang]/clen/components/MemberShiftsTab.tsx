'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Loader2, QrCode, Repeat, ScanLine, UserCheck, Users } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import ConfirmModal from '@/app/components/ConfirmModal';
import { authJson } from '@/lib/http/auth-fetch';

const CheckInScanner = dynamic(() => import('@/app/[lang]/admin/dashboard/components/CheckInScanner'), {
  ssr: false,
  loading: () => <div className="py-10 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>,
});

type EventRef = { id: string; title: string; title_en: string | null; date: string | null; location?: string | null };
type Shift = {
  id: string; title: string; description: string | null; starts_at: string; ends_at: string; capacity: number; role: 'organizer' | 'volunteer';
  grants_check_in: boolean; self_signup: boolean; event: EventRef; taken: number; people: Array<{ id: string; name: string } | null>;
  my_assignment: { id: string; status: string; swap: { id: string; note: string | null; to: { name: string } | null } | null } | null;
  can_cancel: boolean;
};
type Exchange = { id: string; note: string | null; from: { name: string } | null; directed: boolean; already_on_shift: boolean; shift: { id: string; title: string; starts_at: string; ends_at: string; event: EventRef } };
type Data = { shifts: Shift[]; exchange: Exchange[]; checkInEvents: EventRef[]; selfCancelHours: number };

const card = 'bg-white p-6 md:p-8 rounded-[3rem] border border-stone-100 shadow-sm';
const btn = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition disabled:opacity-50';
const primary = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-widest border border-green-200 bg-green-600 text-white hover:bg-green-700 transition disabled:opacity-50';

export default function MemberShiftsTab({ lang }: { lang: string }) {
  const t = useDictionary().memberShifts as Record<string, string>;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const en = lang === 'en';
  const locale = en ? 'en-GB' : 'cs-CZ';
  const [busy, setBusy] = useState<string | null>(null);
  const [offerFor, setOfferFor] = useState<Shift | null>(null);
  const [offerNote, setOfferNote] = useState('');
  const [confirm, setConfirm] = useState<{ title: string; message: string; label: string; run: () => void } | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const q = useQuery({ queryKey: ['member_shifts'], queryFn: () => authJson<Data>('/api/shifts'), refetchInterval: 60_000 });
  const data = q.data;

  const errText = (e: unknown) => {
    const code = e instanceof Error ? e.message : String(e);
    return t[`err_${code}`] || code || t.err_generic;
  };
  const act = async (key: string, payload: Record<string, unknown>, okMsg: string) => {
    setBusy(key);
    try {
      await authJson('/api/shifts', { method: 'POST', json: payload });
      showToast(okMsg, 'success');
      await qc.invalidateQueries({ queryKey: ['member_shifts'] });
      return true;
    } catch (e) {
      showToast(errText(e), 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const evTitle = (e: EventRef) => (en && e.title_en ? e.title_en : e.title);
  const time = (a: string, b: string) => {
    const s = new Date(a);
    const e = new Date(b);
    const sameDay = s.toDateString() === e.toDateString();
    const d = s.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'numeric' });
    const hm = (x: Date) => x.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    return sameDay ? `${d} ${hm(s)}–${hm(e)}` : `${d} ${hm(s)} – ${e.toLocaleString(locale, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
  };

  const mine = useMemo(() => (data?.shifts || []).filter((s) => s.my_assignment), [data?.shifts]);
  const byEvent = useMemo(() => {
    const map = new Map<string, { event: EventRef; shifts: Shift[] }>();
    for (const s of data?.shifts || []) {
      const g = map.get(s.event.id) || { event: s.event, shifts: [] };
      g.shifts.push(s);
      map.set(s.event.id, g);
    }
    return Array.from(map.values());
  }, [data?.shifts]);

  if (q.isLoading) return <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-stone-300" /></div>;
  if (q.error) return <div className={`${card} text-sm font-bold text-red-600`}>{errText(q.error)}</div>;
  if (!data) return null;

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <ConfirmModal
        isOpen={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const c = confirm;
          setConfirm(null);
          c?.run();
        }}
        title={confirm?.title || ''}
        message={confirm?.message || ''}
        confirmLabel={confirm?.label}
        cancelLabel={t.cancel}
        variant="warning"
      />

      <div className={card}>
        <h2 className="text-2xl font-black text-stone-900 tracking-tight flex items-center gap-3"><CalendarClock className="text-green-600" />{t.title}</h2>
        <p className="text-stone-500 font-medium mt-2">{t.subtitle}</p>
      </div>

      {data.checkInEvents.length ? (
        <div className={`${card} border-green-200`}>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h3 className="text-lg font-black text-stone-900 flex items-center gap-2"><ScanLine className="text-green-600" size={20} />{t.checkInTitle}</h3>
              <p className="text-sm font-medium text-stone-500">{t.checkInHint} {data.checkInEvents.map(evTitle).join(', ')}</p>
            </div>
            <button type="button" className={primary} onClick={() => setScannerOpen((v) => !v)}><QrCode size={14} />{scannerOpen ? t.closeScanner : t.openScanner}</button>
          </div>
          {scannerOpen ? (
            <div className="mt-6">
              <CheckInScanner lang={en ? 'en' : 'cs'} events={data.checkInEvents} />
            </div>
          ) : null}
        </div>
      ) : null}

      <section className={card} aria-labelledby="my-shifts">
        <h3 id="my-shifts" className="text-lg font-black text-stone-900 flex items-center gap-2"><UserCheck size={20} className="text-green-600" />{t.myShifts}</h3>
        {mine.length === 0 ? (
          <p className="mt-4 text-xs font-bold uppercase tracking-widest text-stone-400">{t.noMyShifts}</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {mine.map((s) => {
              const a = s.my_assignment!;
              return (
                <li key={s.id} className="rounded-[2rem] bg-stone-50 border border-stone-100 p-5">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <div className="text-[10px] font-black uppercase tracking-widest text-stone-400">{evTitle(s.event)}</div>
                      <div className="font-black text-stone-900">{s.title}</div>
                      <div className="text-sm font-bold text-stone-500">{time(s.starts_at, s.ends_at)}</div>
                      <div className="mt-2 flex flex-wrap gap-1 text-[10px] font-black uppercase">
                        <span className="rounded-full bg-white border border-stone-200 px-2 py-0.5 text-stone-600">{t[`role_${s.role}`]}</span>
                        {s.grants_check_in ? <span className="rounded-full bg-green-100 px-2 py-0.5 text-green-800">{t.withCheckIn}</span> : null}
                        {a.swap ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">{t.offered}{a.swap.to ? ` → ${a.swap.to.name}` : ''}</span> : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {a.swap ? (
                        <button type="button" className={btn} disabled={!!busy} onClick={() => act(`w-${a.swap!.id}`, { action: 'withdraw', swapId: a.swap!.id }, t.withdrawn)}>{t.withdrawOffer}</button>
                      ) : (
                        <button type="button" className={btn} disabled={!!busy} onClick={() => { setOfferFor(s); setOfferNote(''); }}><Repeat size={14} />{t.offer}</button>
                      )}
                      {s.can_cancel ? (
                        <button type="button" className={`${btn} !text-red-600`} disabled={!!busy}
                          onClick={() => setConfirm({ title: s.title, message: t.cancelConfirm, label: t.cancelShift, run: () => act(`c-${a.id}`, { action: 'cancel', assignmentId: a.id }, t.cancelled) })}>
                          {t.cancelShift}
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {!s.can_cancel && !a.swap ? <p className="mt-2 text-xs font-medium text-stone-400">{t.tooLateHint.replace('{h}', String(data.selfCancelHours))}</p> : null}
                  {offerFor?.id === s.id ? (
                    <div className="mt-4 rounded-2xl bg-white border border-stone-200 p-4 space-y-3">
                      <label className="block">
                        <span className="block text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">{t.offerNote}</span>
                        <input value={offerNote} maxLength={500} onChange={(e) => setOfferNote(e.target.value)} placeholder={t.offerNotePlaceholder}
                          className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-green-500" />
                      </label>
                      <div className="flex gap-2">
                        <button type="button" className={primary} disabled={!!busy} onClick={() => act(`o-${a.id}`, { action: 'offer', assignmentId: a.id, note: offerNote.trim() || null }, t.offeredMsg).then((ok) => ok && setOfferFor(null))}>
                          <Repeat size={14} />{t.offerConfirm}
                        </button>
                        <button type="button" className={btn} onClick={() => setOfferFor(null)}>{t.cancel}</button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={card} aria-labelledby="exchange">
        <h3 id="exchange" className="text-lg font-black text-stone-900 flex items-center gap-2"><Repeat size={20} className="text-amber-600" />{t.exchange}</h3>
        <p className="text-sm font-medium text-stone-500 mt-1">{t.exchangeHint}</p>
        {data.exchange.length === 0 ? (
          <p className="mt-4 text-xs font-bold uppercase tracking-widest text-stone-400">{t.noExchange}</p>
        ) : (
          <ul className="mt-4 grid md:grid-cols-2 gap-3">
            {data.exchange.map((x) => (
              <li key={x.id} className="rounded-[2rem] bg-amber-50 border border-amber-100 p-5">
                <div className="text-[10px] font-black uppercase tracking-widest text-amber-700">{evTitle(x.shift.event)}</div>
                <div className="font-black text-stone-900">{x.shift.title}</div>
                <div className="text-sm font-bold text-stone-500">{time(x.shift.starts_at, x.shift.ends_at)}</div>
                <div className="mt-1 text-xs font-medium text-stone-600">{t.offeredBy}: {x.from?.name || '—'}{x.directed ? ` · ${t.directedToYou}` : ''}</div>
                {x.note ? <div className="mt-1 text-xs italic text-stone-500">„{x.note}“</div> : null}
                <button type="button" className={`${primary} mt-3`} disabled={!!busy || x.already_on_shift}
                  onClick={() => setConfirm({ title: x.shift.title, message: t.acceptConfirm, label: t.accept, run: () => act(`a-${x.id}`, { action: 'accept', swapId: x.id }, t.accepted) })}>
                  {x.already_on_shift ? t.alreadyOnShift : t.accept}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card} aria-labelledby="open-shifts">
        <h3 id="open-shifts" className="text-lg font-black text-stone-900 flex items-center gap-2"><Users size={20} className="text-green-600" />{t.openShifts}</h3>
        {byEvent.length === 0 ? (
          <p className="mt-4 text-xs font-bold uppercase tracking-widest text-stone-400">{t.noShifts}</p>
        ) : (
          <div className="mt-4 space-y-6">
            {byEvent.map((g) => (
              <div key={g.event.id}>
                <div className="font-black text-stone-900">{evTitle(g.event)}</div>
                <div className="text-xs font-bold text-stone-400">{g.event.date ? new Date(g.event.date).toLocaleDateString(locale) : ''}{g.event.location ? ` · ${g.event.location}` : ''}</div>
                <ul className="mt-3 grid md:grid-cols-2 gap-3">
                  {g.shifts.map((s) => {
                    const full = s.taken >= s.capacity;
                    const pct = Math.min(100, Math.round((s.taken / Math.max(1, s.capacity)) * 100));
                    return (
                      <li key={s.id} className="rounded-[2rem] bg-stone-50 border border-stone-100 p-5 flex flex-col">
                        <div className="font-black text-stone-900">{s.title}</div>
                        <div className="text-sm font-bold text-stone-500">{time(s.starts_at, s.ends_at)}</div>
                        {s.description ? <div className="mt-1 text-xs text-stone-500">{s.description}</div> : null}
                        <div className="mt-3 flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-200" role="progressbar" aria-valuemin={0} aria-valuemax={s.capacity} aria-valuenow={s.taken} aria-label={t.capacity}>
                            <div className={`h-full ${full ? 'bg-green-600' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-xs font-black text-stone-500">{s.taken}/{s.capacity}</span>
                        </div>
                        {s.people.length ? <div className="mt-2 text-xs text-stone-500">{s.people.filter(Boolean).map((p) => p!.name).join(', ')}</div> : null}
                        <div className="mt-2 flex flex-wrap gap-1 text-[10px] font-black uppercase">
                          <span className="rounded-full bg-white border border-stone-200 px-2 py-0.5 text-stone-600">{t[`role_${s.role}`]}</span>
                          {s.grants_check_in ? <span className="rounded-full bg-green-100 px-2 py-0.5 text-green-800">{t.withCheckIn}</span> : null}
                        </div>
                        <div className="mt-auto pt-4">
                          {s.my_assignment ? (
                            <span className="text-xs font-black uppercase tracking-widest text-green-700">{t.signedUp}</span>
                          ) : !s.self_signup ? (
                            <span className="text-xs font-bold text-stone-400">{t.adminAssigns}</span>
                          ) : (
                            <button type="button" className={primary} disabled={!!busy || full} onClick={() => act(`s-${s.id}`, { action: 'signup', shiftId: s.id }, t.signedUpMsg)}>
                              {full ? t.full : t.signUp}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
