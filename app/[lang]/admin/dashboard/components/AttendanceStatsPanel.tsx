'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { authJson } from '@/lib/http/auth-fetch';
import { useDictionary } from '@/app/context/DictionaryContext';
import type { AttendanceStats } from '@/lib/events/attendance-stats';

const card = 'bg-white p-6 rounded-[2rem] border shadow-sm dark:bg-stone-950 dark:border-stone-800';
const pct = (v: number | null, locale: string) => (v === null ? '—' : `${v.toLocaleString(locale)} %`);

/** Statistiky docházky pro zvolené období (stejný query string jako výroční zpráva). */
export default function AttendanceStatsPanel({ lang, qs, enabled }: { lang: string; qs: string; enabled: boolean }) {
  const t = useDictionary().attendanceStats;
  const locale = lang === 'en' ? 'en-GB' : 'cs-CZ';
  const q = useQuery({
    queryKey: ['admin_attendance_stats', qs],
    enabled,
    queryFn: () => authJson<{ stats: AttendanceStats }>(`/api/admin/events/attendance?${qs}`).then((r) => r.stats),
  });
  const s = q.data;
  const weekdays = t.weekdays as unknown as string[];

  return (
    <div className={card}>
      <h3 className="text-lg font-black text-stone-900 dark:text-white">{t.title}</h3>
      <p className="text-sm font-medium text-stone-500 mb-4">{t.subtitle}</p>
      {q.isLoading ? <Loader2 className="animate-spin text-stone-300" /> : null}
      {q.isError ? <p className="text-sm font-bold text-red-600">{t.loadFailed}</p> : null}
      {s ? (
        <div className="space-y-6">
          <dl className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {([
              [t.events, s.totals.events.toLocaleString(locale)],
              [t.registered, s.totals.registered.toLocaleString(locale)],
              [t.checkedIn, s.totals.checkedIn.toLocaleString(locale)],
              [t.noShowRate, pct(s.totals.noShowRate, locale)],
              [t.avgCheckedIn, s.totals.avgCheckedIn === null ? '—' : s.totals.avgCheckedIn.toLocaleString(locale)],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-2xl bg-stone-50 dark:bg-stone-900 p-4">
                <dt className="text-[10px] font-black uppercase tracking-widest text-stone-400">{label}</dt>
                <dd className="text-xl font-black text-stone-900 dark:text-white">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-stone-500">{t.noShowHint}</p>

          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h4 className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">{t.byCategory}</h4>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-stone-400 text-xs"><th>{t.category}</th><th className="text-right">{t.events}</th><th className="text-right">{t.checkedIn}</th><th className="text-right">{t.noShowRate}</th></tr></thead>
                <tbody>
                  {s.byCategory.map((c) => (
                    <tr key={c.category} className="border-t border-stone-100 dark:border-stone-800"><td className="py-1 font-bold">{c.category}</td><td className="text-right">{c.events}</td><td className="text-right">{c.checkedIn}</td><td className="text-right">{pct(c.noShowRate, locale)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">{t.byWeekday}</h4>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-stone-400 text-xs"><th>{t.weekday}</th><th className="text-right">{t.events}</th><th className="text-right">{t.avgPerEvent}</th></tr></thead>
                <tbody>
                  {s.byWeekday.map((w) => (
                    <tr key={w.weekday} className="border-t border-stone-100 dark:border-stone-800"><td className="py-1 font-bold">{weekdays[w.weekday] || w.weekday}</td><td className="text-right">{w.events}</td><td className="text-right">{w.events ? Math.round((w.checkedIn / w.events) * 10) / 10 : 0}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-x-auto">
            <h4 className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">{t.perEvent}</h4>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-stone-400 text-xs"><th>{t.event}</th><th className="text-right">{t.registered}</th><th className="text-right">{t.checkedIn}</th><th className="text-right">{t.noShowRate}</th><th className="text-right">{t.fillRate}</th></tr></thead>
              <tbody>
                {s.events.slice(0, 50).map((e) => (
                  <tr key={e.id} className="border-t border-stone-100 dark:border-stone-800">
                    <td className="py-1"><span className="font-bold">{e.title}</span> <span className="text-xs text-stone-400">{new Date(e.date).toLocaleDateString(locale)}</span></td>
                    <td className="text-right">{e.registered}</td>
                    <td className="text-right">{e.checkedIn}</td>
                    <td className="text-right">{e.checkedIn > 0 ? pct(e.noShowRate, locale) : '—'}</td>
                    <td className="text-right">{pct(e.fillRate, locale)}</td>
                  </tr>
                ))}
                {!s.events.length ? <tr><td colSpan={5} className="py-2 text-stone-500">{t.empty}</td></tr> : null}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
