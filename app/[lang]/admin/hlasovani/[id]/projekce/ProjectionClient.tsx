'use client';

import React, { useEffect, useState } from 'react';
import { Maximize2, Loader2 } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { authJson } from '@/lib/http/auth-fetch';

type Live = {
  vote: { id: string; title: string; title_en: string | null; status: string; state: string; starts_at: string; ends_at: string; is_secret: boolean; vote_type: string; options: Array<{ key: string; label: string; label_en?: string | null }> };
  participation: { eligible: number; participation: number; ballots: number; quorum_required: number; quorum_met: boolean; abstained: number | null; not_voted: number | null } | null;
  results: { counts: Record<string, number>; leader: string | null; passed: boolean; tie: boolean } | null;
  serverTime: string;
};

function countdown(ms: number) {
  if (ms <= 0) return '00:00:00';
  const s = Math.floor(ms / 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** Projekční režim (valná hromada): účast, kvórum, odpočet; po uzavření sloupcový graf výsledků. */
export default function ProjectionClient({ lang, id }: { lang: 'cs' | 'en'; id: string }) {
  const t = useDictionary().adminVoting;
  const [data, setData] = useState<Live | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const load = () =>
      authJson<Live>(`/api/admin/voting/${id}/live`)
        .then((d) => alive && (setData(d), setError('')))
        .catch((e) => alive && setError(e instanceof Error ? e.message : 'Error'));
    load();
    const h = setInterval(load, 5000);
    const c = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive = false;
      clearInterval(h);
      clearInterval(c);
    };
  }, [id]);

  const full = () => document.documentElement.requestFullscreen?.().catch(() => {});
  const p = data?.participation;
  const pct = p && p.eligible ? Math.min(100, (p.participation / p.eligible) * 100) : 0;
  const quorumPct = p && p.eligible ? Math.min(100, (p.quorum_required / p.eligible) * 100) : 0;
  const label = (o: { label: string; label_en?: string | null }) => (lang === 'en' && o.label_en) || o.label;
  const maxCount = data?.results ? Math.max(1, ...Object.values(data.results.counts)) : 1;
  const target = data ? (data.vote.state === 'upcoming' ? data.vote.starts_at : data.vote.ends_at) : null;

  return (
    <main className="min-h-screen bg-black text-white p-8 md:p-14 flex flex-col gap-10">
      <div className="flex items-start justify-between gap-6">
        <div>
          <div className="text-sm font-black uppercase tracking-[0.3em] text-green-400">{t.projection} · {data?.vote.is_secret ? t.modeSecret : t.modePublic}</div>
          <h1 className="text-4xl md:text-6xl font-black mt-3 leading-tight">{data ? (lang === 'en' && data.vote.title_en) || data.vote.title : '…'}</h1>
        </div>
        <button type="button" onClick={full} className="rounded-2xl border-2 border-white/60 p-3 hover:bg-white/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-green-400" aria-label="Fullscreen"><Maximize2 /></button>
      </div>
      {error ? <div className="text-2xl font-black text-red-300">{error}</div> : null}
      {!data ? <Loader2 className="animate-spin" size={48} /> : (
        <>
          <section className="grid md:grid-cols-3 gap-6">
            <div className="rounded-3xl border-2 border-white/30 p-6">
              <div className="text-sm font-black uppercase tracking-widest text-stone-300">{t.participation}</div>
              <div className="text-6xl font-black mt-2">{p?.participation ?? 0}<span className="text-3xl text-stone-400"> / {p?.eligible ?? 0}</span></div>
            </div>
            <div className={`rounded-3xl border-2 p-6 ${p?.quorum_met ? 'border-green-400' : 'border-amber-400'}`}>
              <div className="text-sm font-black uppercase tracking-widest text-stone-300">{t.quorumRequired}</div>
              <div className="text-6xl font-black mt-2">{p?.quorum_required ?? 0}</div>
              <div className={`mt-2 text-xl font-black ${p?.quorum_met ? 'text-green-300' : 'text-amber-300'}`}>{p?.quorum_met ? t.quorumMet : t.quorumNotMet}</div>
            </div>
            <div className="rounded-3xl border-2 border-white/30 p-6">
              <div className="text-sm font-black uppercase tracking-widest text-stone-300">{data.vote.state === 'upcoming' ? t.startsIn : data.vote.state === 'open' ? t.endsIn : t.status_closed}</div>
              <div className="text-6xl font-black mt-2 font-mono">{target && (data.vote.state === 'upcoming' || data.vote.state === 'open') ? countdown(new Date(target).getTime() - now) : '—'}</div>
            </div>
          </section>
          <div>
            <div className="relative h-8 rounded-full bg-white/10 overflow-hidden" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full bg-green-500 transition-all" style={{ width: `${pct}%` }} />
              <div className="absolute top-0 bottom-0 w-1 bg-amber-300" style={{ left: `${quorumPct}%` }} />
            </div>
            <div className="mt-2 text-lg font-bold text-stone-300">{pct.toFixed(1)} %{p?.abstained != null ? ` · ${t.abstained}: ${p.abstained}` : ''}{p?.not_voted != null ? ` · ${t.notVoted}: ${p.not_voted}` : ''}</div>
          </div>
          {data.results ? (
            <section className="space-y-4">
              <h2 className="text-3xl font-black">{t.results}</h2>
              {data.vote.options.map((o) => {
                const n = data.results?.counts[o.key] || 0;
                return (
                  <div key={o.key}>
                    <div className="flex justify-between text-2xl font-black"><span>{label(o)}</span><span>{n}</span></div>
                    <div className="h-6 rounded-full bg-white/10 overflow-hidden mt-1"><div className={`h-full ${data.results?.leader === o.key ? 'bg-green-500' : 'bg-stone-400'}`} style={{ width: `${(n / maxCount) * 100}%` }} /></div>
                  </div>
                );
              })}
              <div className={`text-4xl font-black ${data.results.passed ? 'text-green-300' : 'text-red-300'}`}>{data.results.passed ? t.passed : t.rejected}</div>
            </section>
          ) : (
            <div className="text-2xl font-bold text-stone-300">{t.resultsAfterClose}</div>
          )}
        </>
      )}
    </main>
  );
}
