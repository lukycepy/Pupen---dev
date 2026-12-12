'use client';

import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import {
  IP_SCHEDULE_MODES,
  describePragueMoment,
  evaluateIpWhitelistWindow,
  nextIpWhitelistStart,
  validateIpSchedule,
  type IpSchedule,
  type IpScheduleMode,
} from '@/lib/security/ip-whitelist';

export type ScheduleDraft = { mode: IpScheduleMode; startAt: string; endAt: string; daysOfWeek: number[]; startTime: string; endTime: string };

export const DEFAULT_SCHEDULE_DRAFT: ScheduleDraft = { mode: 'always', startAt: '', endAt: '', daysOfWeek: [1, 2, 3, 4, 5], startTime: '10:00', endTime: '18:00' };

export const scheduleToDraft = (s: IpSchedule): ScheduleDraft => ({ ...DEFAULT_SCHEDULE_DRAFT, ...s });

export function draftToSchedule(d: ScheduleDraft) {
  if (d.mode === 'once') return { mode: d.mode, startAt: d.startAt, endAt: d.endAt };
  if (d.mode === 'recurring') return { mode: d.mode, daysOfWeek: d.daysOfWeek, startTime: d.startTime, endTime: d.endTime };
  return { mode: d.mode };
}

const PRESETS = [
  { key: 'presetDaily', days: [1, 2, 3, 4, 5, 6, 7] },
  { key: 'presetWeekdays', days: [1, 2, 3, 4, 5] },
  { key: 'presetWeekend', days: [6, 7] },
];

const input = 'mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm dark:bg-black dark:border-white/30';
const pill = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-[11px] font-black uppercase tracking-widest transition ${on ? 'border-green-600 bg-green-600 text-white' : 'border-stone-300'}`;

type Props = {
  lang: string;
  t: Record<string, string>;
  value: ScheduleDraft;
  onChange: (next: ScheduleDraft) => void;
  enabled: boolean;
  envForced: boolean;
};

/** Výběr časového režimu IP whitelistu + živý náhled stavu podle formuláře. */
export default function IpScheduleFields({ lang, t, value, onChange, enabled, envForced }: Props) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  const set = (patch: Partial<ScheduleDraft>) => onChange({ ...value, ...patch });
  const locale = lang === 'en' ? 'en' : 'cs';

  const moment = (date: Date, kind: 'ends' | 'starts') => {
    const w = describePragueMoment(date, now, locale);
    const tpl = w.day === 'today' ? (kind === 'ends' ? t.atTime : t.todayAt) : w.day === 'tomorrow' ? t.tomorrowAt : t.dateAt;
    return tpl.replace('{time}', w.time).replace('{date}', w.date);
  };

  const preview = () => {
    if (envForced) return t.previewEnvForced;
    const parsed = validateIpSchedule(draftToSchedule(value));
    if (!parsed.ok) return t[`err_${parsed.code}`];
    const state = evaluateIpWhitelistWindow(parsed.schedule, now);
    let text: string;
    if (state.active) {
      text = state.endsAt ? t.previewActiveUntil.replace('{when}', moment(state.endsAt, 'ends')) : t.previewActiveAlways;
    } else {
      const next = nextIpWhitelistStart(parsed.schedule, now);
      text = next ? t.previewScheduled.replace('{when}', moment(next, 'starts')) : t.previewExpired;
    }
    return enabled ? text : `${t.previewDisabled} ${text}`;
  };

  return (
    <fieldset className="space-y-3 rounded-xl border border-stone-200 p-4 dark:border-white/20">
      <legend className="flex items-center gap-2 px-1 text-xs font-black uppercase tracking-widest">
        <Clock size={14} /> {t.scheduleTitle}
      </legend>
      <div className="flex flex-wrap gap-4">
        {IP_SCHEDULE_MODES.map((m) => (
          <label key={m} className="flex items-center gap-2 text-sm font-bold">
            <input type="radio" name="ip_schedule_mode" checked={value.mode === m} onChange={() => set({ mode: m })} />
            {t[`mode_${m}`]}
          </label>
        ))}
      </div>

      {value.mode === 'once' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold">{t.from}
            <input type="datetime-local" className={input} value={value.startAt} onChange={(e) => set({ startAt: e.target.value })} />
          </label>
          <label className="text-xs font-bold">{t.to}
            <input type="datetime-local" className={input} value={value.endAt} min={value.startAt || undefined} onChange={(e) => set({ endAt: e.target.value })} />
          </label>
        </div>
      ) : null}

      {value.mode === 'recurring' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button key={p.key} type="button" className={pill(value.daysOfWeek.join() === p.days.join())} onClick={() => set({ daysOfWeek: p.days })}>
                {t[p.key]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => {
              const on = value.daysOfWeek.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  className={pill(on)}
                  onClick={() => set({ daysOfWeek: on ? value.daysOfWeek.filter((x) => x !== d) : [...value.daysOfWeek, d].sort((a, b) => a - b) })}
                >
                  {t[`day_${d}`]}
                </button>
              );
            })}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold">{t.from}
              <input type="time" className={input} value={value.startTime} onChange={(e) => set({ startTime: e.target.value })} />
            </label>
            <label className="text-xs font-bold">{t.to}
              <input type="time" className={input} value={value.endTime} onChange={(e) => set({ endTime: e.target.value })} />
            </label>
          </div>
          <p className="text-xs text-stone-500">{t.overnightHint}</p>
        </div>
      ) : null}

      <p className="text-xs text-stone-500">{t.timezoneHint}</p>
      <p role="status" className="rounded-xl bg-stone-100 p-3 text-sm font-bold dark:bg-stone-900">{preview()}</p>
    </fieldset>
  );
}
