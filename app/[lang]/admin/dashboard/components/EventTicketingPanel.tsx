'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Save, Ticket } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';
import { authJson } from '@/lib/http/auth-fetch';
import type { EventLifecycle, EventTicketingSettings } from '@/lib/events/ticketing-types';

type Resp = { settings: EventTicketingSettings; moduleVisibility: string; waitlistCount: number; transitions: Record<EventLifecycle, EventLifecycle[]> };

const toLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** Pokročilý ticketing akce: stav, kapacita/cena člen × veřejnost, early access, týmy, +1, storno, předání, waitlist, připomínky. */
export default function EventTicketingPanel({ eventId, readOnly }: { eventId: string; readOnly?: boolean }) {
  const t = useDictionary().ticketingAdmin;
  const { showToast } = useToast();
  const qc = useQueryClient();
  const key = ['admin_event_ticketing', eventId];
  const q = useQuery({ queryKey: key, queryFn: () => authJson<Resp>(`/api/admin/events/ticketing?eventId=${eventId}`) });
  const [f, setF] = useState<EventTicketingSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (q.data?.settings) setF(q.data.settings);
  }, [q.data]);

  if (q.isLoading || !f) return <div className="py-6 flex justify-center"><Loader2 className="animate-spin text-stone-400" /></div>;
  const set = (patch: Partial<EventTicketingSettings>) => setF((p) => (p ? { ...p, ...patch } : p));
  const cur = q.data?.settings.lifecycle_status || null;
  const allowed = cur ? [cur, ...(q.data?.transitions[cur] || [])] : (['draft', 'planned', 'open', 'sold_out', 'ended', 'cancelled'] as EventLifecycle[]);

  const save = async () => {
    setSaving(true);
    try {
      await authJson('/api/admin/events/ticketing', { method: 'PUT', json: { eventId, ...f } });
      showToast(t.saved, 'success');
      qc.invalidateQueries({ queryKey: key });
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      showToast((t.errors as Record<string, string>)[code] || code, 'error');
    } finally {
      setSaving(false);
    }
  };

  const input = 'w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 px-3 py-2 text-sm font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500';
  const label = 'block text-[10px] font-black uppercase tracking-widest text-stone-600 dark:text-stone-300 mb-1';
  const num = (k: keyof EventTicketingSettings, l: string) => (
    <label>
      <span className={label}>{l}</span>
      <input type="number" min={0} className={input} disabled={readOnly} value={f[k] == null ? '' : String(f[k])} onChange={(e) => set({ [k]: e.target.value === '' ? null : Number(e.target.value) } as Partial<EventTicketingSettings>)} />
    </label>
  );
  const check = (k: keyof EventTicketingSettings, l: string) => (
    <label className="flex items-center gap-2 text-sm font-bold text-stone-800 dark:text-stone-100">
      <input type="checkbox" disabled={readOnly} checked={f[k] === true} onChange={(e) => set({ [k]: e.target.checked } as Partial<EventTicketingSettings>)} /> {l}
    </label>
  );

  return (
    <section className="rounded-[2rem] border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-black text-lg text-stone-900 dark:text-white flex items-center gap-2"><Ticket size={18} className="text-green-600 dark:text-green-400" /> {t.title}</h3>
        <span className={`rounded-lg px-2 py-1 text-[10px] font-black uppercase ${q.data?.moduleVisibility === 'hidden' ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100' : 'bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-100'}`}>
          {q.data?.moduleVisibility === 'hidden' ? t.moduleOff : t.moduleOn}
        </span>
      </div>
      <p className="text-xs font-medium text-stone-600 dark:text-stone-300">{t.hint}</p>

      <div className="grid md:grid-cols-3 gap-4">
        <label>
          <span className={label}>{t.lifecycle}</span>
          <select className={input} disabled={readOnly} value={f.lifecycle_status || ''} onChange={(e) => set({ lifecycle_status: (e.target.value || null) as EventLifecycle | null })}>
            <option value="">{t.lifecycleAuto}</option>
            {allowed.map((s) => <option key={s} value={s}>{(t.lifecycleStates as Record<string, string>)[s] || s}</option>)}
          </select>
        </label>
        <label>
          <span className={label}>{t.earlyAccess}</span>
          <input type="datetime-local" className={input} disabled={readOnly} value={toLocal(f.early_access_until)} onChange={(e) => set({ early_access_until: e.target.value ? new Date(e.target.value).toISOString() : null })} />
        </label>
        <div className="text-xs font-bold text-stone-700 dark:text-stone-200 self-end">{t.waitlistCount}: {q.data?.waitlistCount ?? 0}</div>
        {num('member_capacity', t.memberCapacity)}
        {num('public_capacity', t.publicCapacity)}
        <div />
        {num('member_price_czk', t.memberPrice)}
        {num('public_price_czk', t.publicPrice)}
        <div className="text-[11px] font-medium text-stone-600 dark:text-stone-300 self-end">{t.priceHint}</div>
      </div>

      <div className="grid md:grid-cols-3 gap-4 items-end">
        {check('team_registration_enabled', t.teams)}
        {f.team_registration_enabled ? num('team_min_size', t.teamMin) : <div />}
        {f.team_registration_enabled ? num('team_max_size', t.teamMax) : <div />}
        {check('plus_one_enabled', t.plusOne)}
        <div /><div />
        {check('self_cancel_enabled', t.selfCancel)}
        {f.self_cancel_enabled ? num('cancel_deadline_hours', t.cancelDeadline) : <div />}
        <div />
        {check('self_transfer_enabled', t.selfTransfer)}
        <div /><div />
        {check('waitlist_auto_enabled', t.waitlistAuto)}
        {f.waitlist_auto_enabled ? num('waitlist_offer_hours', t.waitlistHours) : <div />}
        <div />
        {num('payment_due_days', t.paymentDueDays)}
        {check('reminders_enabled', t.reminders)}
      </div>

      {!readOnly ? (
        <button type="button" onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-xl px-5 py-3 text-[10px] font-black uppercase tracking-widest bg-green-700 text-white hover:bg-green-800 disabled:opacity-50">
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} {t.save}
        </button>
      ) : null}
    </section>
  );
}
