'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Calendar, Clock, Download, FileText, Link2, Package, RefreshCw, Users, Wallet } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import AttendanceStatsPanel from './AttendanceStatsPanel';
import { useDictionary } from '@/app/context/DictionaryContext';
import { SkeletonTabContent } from '@/app/[lang]/components/Skeleton';
import type { AnnualReportData, ReportMonth } from '@/lib/reports/annual-report';

type Period = 'semester' | 'academic' | 'calendar' | 'custom';
type TrendKey = 'events' | 'attendance' | 'newMembers' | 'hours';

async function token() {
  const { data } = await supabase.auth.getSession();
  const t = data.session?.access_token;
  if (!t) throw new Error('Unauthorized');
  return t;
}

async function download(url: string, filename: string) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${await token()}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

const card = 'bg-white p-6 rounded-[2rem] border shadow-sm dark:bg-stone-950 dark:border-stone-800';
const btn =
  'inline-flex items-center gap-2 rounded-2xl border-2 border-black bg-white px-4 py-2.5 text-xs font-black uppercase tracking-widest text-black transition hover:border-green-600 hover:text-green-700 disabled:opacity-50 dark:border-white dark:bg-black dark:text-white';
const input = 'rounded-xl border-2 border-stone-200 bg-white px-3 py-2 text-sm font-bold dark:border-stone-700 dark:bg-black dark:text-white';

/** Jednoduchý sloupcový graf trendu (čisté SVG, jedna řada, tooltip po najetí). */
function TrendChart({ months, metric, label, locale }: { months: ReportMonth[]; metric: TrendKey; label: string; locale: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 220;
  const padL = 36;
  const padB = 28;
  const padT = 16;
  const values = months.map((m) => Number(m[metric]) || 0);
  const max = Math.max(1, ...values);
  const nice = (() => {
    const p = Math.pow(10, Math.floor(Math.log10(max)));
    const f = max / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  })();
  const plotW = W - padL - 8;
  const plotH = H - padT - padB;
  const slot = plotW / Math.max(1, months.length);
  const barW = Math.max(6, Math.min(42, slot - 2 - slot * 0.3));
  const monthLabel = (k: string) => {
    const [y, m] = k.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(locale, { month: 'short' });
  };
  const ticks = [0, nice / 2, nice];

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={label}>
        {ticks.map((t) => {
          const y = padT + plotH - (t / nice) * plotH;
          return (
            <g key={t}>
              <line x1={padL} x2={W - 8} y1={y} y2={y} stroke="currentColor" className="text-stone-200 dark:text-stone-800" strokeWidth={1} />
              <text x={padL - 6} y={y + 4} textAnchor="end" className="fill-stone-400 text-[10px] font-bold">
                {Math.round(t * 10) / 10}
              </text>
            </g>
          );
        })}
        {months.map((m, i) => {
          const v = values[i];
          const h = (v / nice) * plotH;
          const x = padL + i * slot + (slot - barW) / 2;
          const y = padT + plotH - h;
          const r = Math.min(4, barW / 2, h);
          return (
            <g key={m.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={padL + i * slot} y={padT} width={slot} height={plotH} fill="transparent" />
              {h > 0 ? (
                <path
                  d={`M${x},${padT + plotH} V${y + r} Q${x},${y} ${x + r},${y} H${x + barW - r} Q${x + barW},${y} ${x + barW},${y + r} V${padT + plotH} Z`}
                  className={hover === i ? 'fill-green-700 dark:fill-green-400' : 'fill-green-600 dark:fill-green-500'}
                />
              ) : null}
              <text x={padL + i * slot + slot / 2} y={H - 8} textAnchor="middle" className="fill-stone-500 text-[10px] font-bold">
                {monthLabel(m.month)}
              </text>
            </g>
          );
        })}
        <line x1={padL} x2={W - 8} y1={padT + plotH} y2={padT + plotH} stroke="currentColor" className="text-stone-300 dark:text-stone-700" strokeWidth={1} />
      </svg>
      {hover !== null && months[hover] ? (
        <div
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-xl border bg-white px-3 py-2 text-xs font-bold text-stone-900 shadow-md dark:border-stone-700 dark:bg-stone-900 dark:text-white"
          style={{ left: `${((padL + hover * slot + slot / 2) / W) * 100}%` }}
        >
          <div className="text-stone-500">{months[hover].month}</div>
          <div>
            {label}: {values[hover]}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function ReportsTab({ lang }: { lang: string }) {
  const dict = useDictionary() as unknown as { adminReports: Record<string, any> };
  const t = dict.adminReports;
  const locale = lang === 'en' ? 'en-GB' : 'cs-CZ';
  const [period, setPeriod] = useState<Period>('semester');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [metric, setMetric] = useState<TrendKey>('attendance');
  const [busy, setBusy] = useState<'pdf' | 'csv' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const qs = useMemo(() => {
    const p = new URLSearchParams({ period });
    if (period === 'custom' && from && to) {
      p.set('from', from);
      p.set('to', to);
    }
    return p.toString();
  }, [from, period, to]);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['admin_reports', qs],
    enabled: period !== 'custom' || (!!from && !!to),
    queryFn: async () => {
      const res = await fetch(`/api/admin/analytics/report?${qs}`, { headers: { Authorization: `Bearer ${await token()}` } });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Error');
      return json.report as AnnualReportData;
    },
  });

  const run = async (kind: 'pdf' | 'csv') => {
    if (!data) return;
    setBusy(kind);
    setError(null);
    try {
      const base = `${data.range.from}_${data.range.to}`;
      if (kind === 'pdf') await download(`/api/admin/analytics/report-pdf?${qs}`, `pupen-vyrocni-zprava-${base}.pdf`);
      else await download(`/api/admin/analytics/report?${qs}&format=csv`, `pupen-prehled-${base}.csv`);
    } catch {
      setError(t.loadFailed);
    } finally {
      setBusy(null);
    }
  };

  const czk = (n: number) => `${Math.round(n).toLocaleString(locale)} Kč`;
  const k = data?.kpi;

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className={card}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-2xl font-black text-stone-900 dark:text-white">{t.title}</h2>
            <p className="text-sm font-medium text-stone-500">{t.subtitle}</p>
            {data ? <p className="mt-1 text-xs font-black uppercase tracking-widest text-green-700 dark:text-green-400">{data.range.label} · {data.range.from} – {data.range.to}</p> : null}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">{t.period}</span>
              <select className={input} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
                {(['semester', 'academic', 'calendar', 'custom'] as Period[]).map((p) => (
                  <option key={p} value={p}>
                    {t.periods[p]}
                  </option>
                ))}
              </select>
            </label>
            {period === 'custom' ? (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">{t.from}</span>
                  <input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">{t.to}</span>
                  <input type="date" className={input} value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
                </label>
              </>
            ) : null}
            <button type="button" className={btn} onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /> {t.refresh}
            </button>
            <button type="button" className={btn} onClick={() => run('csv')} disabled={!data || !!busy}>
              <Download size={14} /> {t.exportCsv}
            </button>
            <button
              type="button"
              onClick={() => run('pdf')}
              disabled={!data || !!busy}
              className="inline-flex items-center gap-2 rounded-2xl border-2 border-green-600 bg-green-600 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-white transition hover:bg-green-500 disabled:opacity-50"
            >
              <FileText size={14} /> {busy === 'pdf' ? t.generating : t.generatePdf}
            </button>
          </div>
        </div>
        {error ? <p className="mt-3 text-sm font-bold text-red-600">{error}</p> : null}
      </div>

      {isLoading ? (
        <SkeletonTabContent />
      ) : isError || !data || !k ? (
        period === 'custom' && (!from || !to) ? null : <div className={`${card} font-bold text-stone-600`}>{t.loadFailed}</div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { label: t.kpi.events, value: k.events, hint: `${t.kpi.attendance}: ${k.attendance}`, icon: Calendar },
              { label: t.kpi.activeMembers, value: k.activeMembers, hint: `${t.kpi.newMembers}: ${k.newMembers}`, icon: Users },
              { label: t.kpi.volunteerHours, value: `${k.volunteerHours} h`, hint: `${t.kpi.shifts}: ${k.shifts}`, icon: Clock },
              { label: t.kpi.loans, value: k.loans, hint: `${k.loanedUnits} ×`, icon: Package },
              { label: t.kpi.balance, value: czk(k.eventBalance), hint: `${t.kpi.shopRevenue}: ${czk(k.shopRevenue)}`, icon: Wallet },
            ].map((s) => (
              <div key={s.label} className={card}>
                <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-stone-400">
                  <s.icon size={14} className="text-green-600" /> {s.label}
                </div>
                <div className="mt-2 text-2xl font-black text-stone-900 dark:text-white">{s.value}</div>
                <div className="text-xs font-bold text-stone-500">{s.hint}</div>
              </div>
            ))}
          </div>

          <div className={card}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 text-lg font-black text-stone-900 dark:text-white">
                <BarChart3 size={18} className="text-green-600" /> {t.trendTitle}
              </h3>
              <div className="flex flex-wrap gap-1" role="tablist">
                {(['events', 'attendance', 'newMembers', 'hours'] as TrendKey[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={metric === m}
                    onClick={() => setMetric(m)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-black ${metric === m ? 'bg-green-600 text-white' : 'bg-stone-100 text-stone-600 dark:bg-stone-900 dark:text-stone-300'}`}
                  >
                    {t.trend[m]}
                  </button>
                ))}
              </div>
            </div>
            <TrendChart months={data.months} metric={metric} label={t.trend[metric]} locale={locale} />
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-bold text-stone-500">{t.trendTitle} · {t.cols.month}</summary>
              <table className="mt-2 w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-stone-400">
                    <th className="py-1">{t.cols.month}</th>
                    {(['events', 'attendance', 'newMembers', 'hours'] as TrendKey[]).map((m) => (
                      <th key={m} className="py-1 text-right">{t.trend[m]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.months.map((m) => (
                    <tr key={m.month} className="border-t border-stone-100 dark:border-stone-800">
                      <td className="py-1 font-bold">{m.month}</td>
                      <td className="py-1 text-right">{m.events}</td>
                      <td className="py-1 text-right">{m.attendance}</td>
                      <td className="py-1 text-right">{m.newMembers}</td>
                      <td className="py-1 text-right">{m.hours}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className={card}>
              <h3 className="mb-3 text-lg font-black text-stone-900 dark:text-white">{t.topEvents}</h3>
              {data.events.length === 0 ? (
                <p className="text-sm font-bold text-stone-400">{t.noData}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[10px] uppercase tracking-widest text-stone-400">
                      <th className="py-1">{t.cols.event}</th>
                      <th className="py-1">{t.cols.date}</th>
                      <th className="py-1 text-right">{t.cols.attendance}</th>
                      <th className="py-1 text-right">{t.cols.balance}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.events.slice(0, 10).map((e) => (
                      <tr key={e.id} className="border-t border-stone-100 dark:border-stone-800">
                        <td className="py-1.5 font-bold">{e.title}</td>
                        <td className="py-1.5 text-stone-500">{new Date(`${e.date}T12:00:00Z`).toLocaleDateString(locale)}</td>
                        <td className="py-1.5 text-right">{e.attendance}</td>
                        <td className="py-1.5 text-right">{e.income || e.expenses ? czk(e.balance) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className={card}>
              <h3 className="mb-3 flex items-center gap-2 text-lg font-black text-stone-900 dark:text-white">
                <Link2 size={18} className="text-green-600" /> {t.topIg}
              </h3>
              {data.links.length === 0 ? (
                <p className="text-sm font-bold text-stone-400">{t.noData}</p>
              ) : (
                <ul className="space-y-2">
                  {data.links.map((l) => {
                    const max = data.links[0]?.clicks || 1;
                    return (
                      <li key={`${l.source}-${l.title}`}>
                        <div className="flex justify-between text-sm font-bold">
                          <span className="truncate">{l.title}</span>
                          <span className="text-stone-500">{l.clicks}</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-stone-100 dark:bg-stone-900">
                          <div className="h-1.5 rounded-full bg-green-600" style={{ width: `${(l.clicks / max) * 100}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className={card}>
              <h3 className="mb-3 text-lg font-black text-stone-900 dark:text-white">{t.inventory}</h3>
              {data.assets.length === 0 ? (
                <p className="text-sm font-bold text-stone-400">{t.noData}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[10px] uppercase tracking-widest text-stone-400">
                      <th className="py-1">{t.cols.item}</th>
                      <th className="py-1 text-right">{t.cols.loans}</th>
                      <th className="py-1 text-right">{t.cols.qty}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.assets.map((a) => (
                      <tr key={a.name} className="border-t border-stone-100 dark:border-stone-800">
                        <td className="py-1.5 font-bold">{a.name}</td>
                        <td className="py-1.5 text-right">{a.loans}</td>
                        <td className="py-1.5 text-right">{a.qty}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className={card}>
              <h3 className="mb-3 text-lg font-black text-stone-900 dark:text-white">{t.finance}</h3>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <dt className="font-bold text-stone-500">{t.cols.income}</dt>
                <dd className="text-right font-black">{czk(k.eventIncome)}</dd>
                <dt className="font-bold text-stone-500">{t.cols.expenses}</dt>
                <dd className="text-right font-black">{czk(k.eventExpenses)}</dd>
                <dt className="font-bold text-stone-500">{t.kpi.balance}</dt>
                <dd className={`text-right font-black ${k.eventBalance < 0 ? 'text-red-600' : 'text-green-700 dark:text-green-400'}`}>{czk(k.eventBalance)}</dd>
                <dt className="font-bold text-stone-500">{t.kpi.shopRevenue}</dt>
                <dd className="text-right font-black">{czk(k.shopRevenue)}</dd>
              </dl>
            </div>
          </div>
        </>
      )}
      <AttendanceStatsPanel lang={lang} qs={qs} enabled={period !== 'custom' || (!!from && !!to)} />
    </div>
  );
}
