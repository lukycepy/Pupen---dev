'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Bus, RefreshCw } from 'lucide-react';

type Dep = { line: string; headsign: string; stop: string; platform: string | null; departureAt: string; minutes: number; delayMinutes: number | null };
type Result = { status: 'ok' | 'unconfigured' | 'unavailable'; fetchedAt: string; departures: Dep[] };

export default function DopravaPage() {
  const lang = ((useParams()?.lang as string) || 'cs') === 'en' ? 'en' : 'cs';
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const [data, setData] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/transit/departures', { cache: 'no-store' });
      setData(await res.json());
    } catch {
      setData({ status: 'unavailable', fetchedAt: new Date().toISOString(), departures: [] });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  const byLine = (line: string) => (data?.departures || []).filter((d) => d.line === line).slice(0, 6);

  return (
    <div className="min-h-screen bg-stone-50 py-24 px-6">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="text-center space-y-3">
          <h1 className="text-5xl font-black text-stone-900 uppercase tracking-tighter">{tx('Odjezdy MHD', 'Live departures')}</h1>
          <p className="text-lg text-stone-500 font-medium">{tx('Nejbližší odjezdy linek 107 a 147 od kampusu ČZU.', 'Next departures of lines 107 and 147 from the ČZU campus.')}</p>
          <button onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-2xl bg-green-600 text-white px-5 py-3 text-xs font-black uppercase tracking-widest hover:bg-green-700 disabled:opacity-50">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {tx('Obnovit', 'Refresh')}
          </button>
        </div>
        {data && data.status !== 'ok' ? (
          <div className="bg-white border rounded-3xl p-8 text-center text-stone-600 font-medium">
            {data.status === 'unconfigured'
              ? tx('Živé odjezdy zatím nejsou nakonfigurované.', 'Live departures are not configured yet.')
              : tx('Odjezdy se teď nepodařilo načíst, zkuste to za chvíli.', 'Departures could not be loaded right now, please try again shortly.')}
          </div>
        ) : null}
        {data?.status === 'ok' ? (
          <div className="grid md:grid-cols-2 gap-6">
            {['107', '147'].map((line) => (
              <div key={line} className="bg-white border rounded-3xl p-6 shadow-sm">
                <h2 className="flex items-center gap-2 text-2xl font-black text-stone-900 mb-4"><Bus size={22} /> {tx('Linka', 'Line')} {line}</h2>
                <ul className="divide-y divide-stone-100">
                  {byLine(line).map((d, i) => (
                    <li key={i} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-bold text-stone-900 truncate">{d.headsign || '—'}</div>
                        <div className="text-xs text-stone-500">{d.stop}{d.platform ? ` · ${tx('nást.', 'platform')} ${d.platform}` : ''}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xl font-black text-green-700">{d.minutes === 0 ? tx('nyní', 'now') : `${d.minutes} min`}</div>
                        {d.delayMinutes && d.delayMinutes > 0 ? <div className="text-xs font-bold text-red-600">+{d.delayMinutes} min</div> : null}
                      </div>
                    </li>
                  ))}
                  {!byLine(line).length ? <li className="py-3 text-stone-500 text-sm">{tx('Žádné nejbližší odjezdy.', 'No upcoming departures.')}</li> : null}
                </ul>
              </div>
            ))}
          </div>
        ) : null}
        <p className="text-center text-[10px] font-black uppercase tracking-widest text-stone-400">{tx('Zdroj: PID / Golemio', 'Source: PID / Golemio')}</p>
      </div>
    </div>
  );
}
