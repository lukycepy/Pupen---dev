'use client';

import React, { useCallback, useEffect, useState } from 'react';

type P = { eventId: string; lang: 'cs' | 'en' };
const card = 'rounded-2xl border-2 border-black p-4';
const inp = 'w-full rounded-xl border-2 border-black px-4 py-3 text-base font-bold outline-none focus:ring-2 focus:ring-green-500';
const btn = 'rounded-xl border-2 border-black bg-black px-5 py-3 text-sm font-black uppercase tracking-widest text-white active:scale-95 disabled:opacity-50';

function useSection<T>(eventId: string, section: string, pollMs = 0) {
  const [rows, setRows] = useState<T[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      const d = await fetch(`/api/events/live?event=${eventId}&section=${section}`, { cache: 'no-store' }).then((r) => r.json());
      setRows(d.rows || []);
      setEnabled(d.enabled !== false);
    } catch { /* ponech poslední data */ } finally { setLoading(false); }
  }, [eventId, section]);
  useEffect(() => {
    load();
    if (!pollMs) return;
    const t = setInterval(load, pollMs);
    return () => clearInterval(t);
  }, [load, pollMs]);
  return { rows, enabled, loading, load };
}

const tz = 'Europe/Prague';

export function ScheduleLive({ eventId, lang }: P) {
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const { rows, loading } = useSection<{ id: string; starts_at: string; ends_at: string | null; title_cs: string; title_en: string | null; stage: string | null; description: string | null }>(eventId, 'schedule', 30_000);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const loc = lang === 'en' ? 'en-GB' : 'cs-CZ';
  const hm = (iso: string) => new Date(iso).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit', timeZone: tz });
  const dayKey = (iso: string) => new Date(iso).toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: tz });
  const isLive = (r: (typeof rows)[number], i: number) => {
    const s = +new Date(r.starts_at);
    const e = r.ends_at ? +new Date(r.ends_at) : rows[i + 1] ? +new Date(rows[i + 1].starts_at) : s + 3600_000;
    return now >= s && now < e;
  };
  const nextIdx = rows.findIndex((r) => +new Date(r.starts_at) > now);
  if (loading) return <p>…</p>;
  if (!rows.length) return <p className="font-bold">{tx('Program zatím nebyl zveřejněn.', 'The programme has not been published yet.')}</p>;
  let lastDay = '';
  return (
    <ol className="space-y-3">
      {rows.map((r, i) => {
        const day = dayKey(r.starts_at);
        const head = day !== lastDay ? <li key={`d${r.id}`} className="pt-3 text-xs font-black uppercase tracking-[0.2em]">{day}</li> : null;
        lastDay = day;
        const live = isLive(r, i);
        const next = i === nextIdx;
        return (
          <React.Fragment key={r.id}>
            {head}
            <li className={`${card} ${live ? 'bg-green-600 text-white border-green-600' : next ? 'border-green-600' : ''}`}>
              <div className="flex items-center justify-between gap-2 text-xs font-black uppercase tracking-widest">
                <span>{hm(r.starts_at)}{r.ends_at ? `–${hm(r.ends_at)}` : ''}{r.stage ? ` · ${r.stage}` : ''}</span>
                {live ? <span>● {tx('Právě probíhá', 'Happening now')}</span> : next ? <span>{tx('Následuje', 'Up next')}</span> : null}
              </div>
              <div className="mt-1 text-lg font-black">{lang === 'en' && r.title_en ? r.title_en : r.title_cs}</div>
              {r.description ? <p className="text-sm font-medium">{r.description}</p> : null}
            </li>
          </React.Fragment>
        );
      })}
    </ol>
  );
}

export function RaffleLive({ eventId, lang }: P) {
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const { rows, load } = useSection<{ id: string; prize_name: string; donor: string | null; winning_ticket_number: string | null; status: string }>(eventId, 'raffle');
  const [ticket, setTicket] = useState('');
  const [res, setRes] = useState<{ result?: string; prizes?: { prize_name: string; donor: string | null }[]; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await fetch(`/api/events/raffle?event=${eventId}&ticket=${encodeURIComponent(ticket)}`, { cache: 'no-store' });
      setRes(await r.json());
    } catch { setRes({ error: 'ERR' }); } finally { setBusy(false); }
  };
  const drawn = rows.filter((r) => r.status !== 'pending');
  return (
    <div className="space-y-8">
      <form onSubmit={check} className="space-y-3">
        <label className="block text-xs font-black uppercase tracking-widest" htmlFor="ticket">{tx('Číslo vašeho lístku', 'Your ticket number')}</label>
        <input id="ticket" inputMode="numeric" className={inp} value={ticket} onChange={(e) => setTicket(e.target.value)} maxLength={40} required />
        <button className={btn} disabled={busy || !ticket.trim()}>{tx('Ověřit', 'Check')}</button>
        {res ? (
          <div role="status" className={`${card} ${res.result === 'won' ? 'bg-green-600 text-white border-green-600' : ''} font-bold`}>
            {res.error ? tx('Něco se nepovedlo, zkuste to znovu.', 'Something went wrong, try again.')
              : res.result === 'won' ? <>🎉 {tx('Vyhráli jste:', 'You won:')} {res.prizes?.map((p) => p.prize_name).join(', ')}. {tx('Cenu vyzvedněte u infostánku.', 'Collect your prize at the info desk.')}</>
              : res.result === 'not_drawn' ? tx('Tento lístek zatím nic nevyhrál – losování ještě neskončilo.', 'No win for this ticket yet – the draw is not finished.')
              : tx('Tento lístek bohužel nic nevyhrál.', 'Unfortunately this ticket did not win.')}
          </div>
        ) : null}
      </form>
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-black uppercase tracking-[0.2em]">{tx('Vylosované ceny', 'Drawn prizes')}</h2>
          <button type="button" onClick={load} className="rounded-xl border-2 border-black px-3 py-2 text-[10px] font-black uppercase tracking-widest">{tx('Obnovit', 'Refresh')}</button>
        </div>
        <ul className="space-y-2">
          {drawn.map((p) => (
            <li key={p.id} className={card}>
              <b>{p.prize_name}</b>{p.donor ? <span className="text-sm"> · {p.donor}</span> : null}
              <div className="text-sm font-black">{tx('Lístek č.', 'Ticket #')} {p.winning_ticket_number}{p.status === 'claimed' ? ` · ${tx('vyzvednuto', 'claimed')}` : ''}</div>
            </li>
          ))}
          {!drawn.length ? <li className="font-bold">{tx('Zatím nebylo nic vylosováno.', 'Nothing drawn yet.')}</li> : null}
        </ul>
      </section>
    </div>
  );
}

const TIERS = ['general', 'main', 'partner', 'raffle_donor'] as const;
export function SponsorsBlock({ eventId, lang }: P) {
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const { rows } = useSection<{ id: string; name: string; tier: string; logo_url: string | null; website_url: string | null }>(eventId, 'sponsors');
  const label: Record<string, string> = { general: tx('Generální partner', 'General partner'), main: tx('Hlavní partneři', 'Main partners'), partner: tx('Partneři', 'Partners'), raffle_donor: tx('Dárci cen do tomboly', 'Raffle donors') };
  if (!rows.length) return null;
  return (
    <section aria-label={tx('Sponzoři akce', 'Event sponsors')} className="space-y-5">
      {TIERS.map((t) => {
        const list = rows.filter((r) => r.tier === t);
        if (!list.length) return null;
        return (
          <div key={t}>
            <h3 className="mb-2 text-xs font-black uppercase tracking-[0.2em]">{label[t]}</h3>
            <ul className="flex flex-wrap gap-3">
              {list.map((s) => {
                const inner = s.logo_url
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={s.logo_url} alt={s.name} className={`${t === 'general' ? 'h-20' : t === 'main' ? 'h-14' : 'h-10'} w-auto object-contain`} loading="lazy" />
                  : <span className="font-black">{s.name}</span>;
                return (
                  <li key={s.id} className="rounded-xl border border-stone-200 bg-white px-4 py-3">
                    {s.website_url ? <a href={s.website_url} target="_blank" rel="noopener noreferrer sponsored" aria-label={s.name}>{inner}</a> : inner}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

export function WallUpload({ eventId, lang, enabled }: P & { enabled: boolean }) {
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const [nick, setNick] = useState('');
  const [hp, setHp] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!enabled) return <p className="font-bold">{tx('Fotostěna pro tuto akci není aktivní.', 'The photo wall is not active for this event.')}</p>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setMsg(tx('Povolené jsou JPG, PNG nebo WebP.', 'Only JPG, PNG or WebP allowed.'));
    if (file.size > 8 * 1024 * 1024) return setMsg(tx('Fotka je větší než 8 MB.', 'Photo is larger than 8 MB.'));
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set('event', eventId); fd.set('file', file); fd.set('caption', caption); fd.set('nick', nick); fd.set('hp', hp);
      const r = await fetch('/api/events/wall', { method: 'POST', body: fd });
      if (!r.ok) throw new Error(r.status === 429 ? tx('Příliš mnoho nahrání, zkuste to za chvíli.', 'Too many uploads, try again shortly.') : tx('Nahrání se nepovedlo.', 'Upload failed.'));
      setMsg(tx('Díky! Fotka se objeví na stěně po schválení.', 'Thanks! Your photo will appear after approval.'));
      setFile(null); setCaption('');
    } catch (err) { setMsg(err instanceof Error ? err.message : 'Error'); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className={inp} onChange={(e) => setFile(e.target.files?.[0] || null)} aria-label={tx('Fotka', 'Photo')} required />
      <input className={inp} placeholder={tx('Popisek (nepovinné)', 'Caption (optional)')} maxLength={140} value={caption} onChange={(e) => setCaption(e.target.value)} />
      <input className={inp} placeholder={tx('Přezdívka (nepovinné)', 'Nickname (optional)')} maxLength={40} value={nick} onChange={(e) => setNick(e.target.value)} />
      <input className="hidden" tabIndex={-1} autoComplete="off" aria-hidden value={hp} onChange={(e) => setHp(e.target.value)} />
      <button className={btn} disabled={busy || !file}>{busy ? '…' : tx('Nahrát', 'Upload')}</button>
      {msg ? <p role="status" className="font-bold">{msg}</p> : null}
    </form>
  );
}

export function WallProjector({ eventId, lang }: P) {
  const tx = (cs: string, en: string) => (lang === 'en' ? en : cs);
  const { rows, enabled } = useSection<{ id: string; image_url: string; caption: string | null; author_nick: string | null }>(eventId, 'wall', 20_000);
  const [i, setI] = useState(0);
  const [qr, setQr] = useState('');
  useEffect(() => {
    let alive = true;
    import('qrcode').then(({ default: QR }) => QR.toDataURL(`${window.location.origin}/${lang}/akce/${eventId}/fotostena`, { margin: 1, width: 240 })).then((u) => alive && setQr(u)).catch(() => {});
    return () => { alive = false; };
  }, [eventId, lang]);
  useEffect(() => {
    if (rows.length < 2) return;
    const t = setInterval(() => setI((v) => v + 1), 7000);
    return () => clearInterval(t);
  }, [rows.length]);
  const cur = rows.length ? rows[i % rows.length] : null;
  const fs = () => { document.documentElement.requestFullscreen?.().catch(() => {}); };
  return (
    <div className="fixed inset-0 z-[200] bg-black text-white flex items-center justify-center">
      {cur ? (
        <figure className="flex h-full w-full flex-col items-center justify-center p-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={cur.id} src={cur.image_url} alt={cur.caption || ''} className="max-h-[85vh] max-w-full object-contain" />
          {cur.caption || cur.author_nick ? <figcaption className="mt-4 text-2xl font-black">{cur.caption}{cur.author_nick ? ` — ${cur.author_nick}` : ''}</figcaption> : null}
        </figure>
      ) : (
        <p className="text-3xl font-black">{enabled ? tx('Čekáme na první fotky…', 'Waiting for the first photos…') : tx('Fotostěna není aktivní.', 'Photo wall is not active.')}</p>
      )}
      <div className="absolute bottom-4 right-4 rounded-2xl bg-white p-2 text-center text-black">
        {qr ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={qr} alt="QR" width={120} height={120} /> : null}
        <div className="text-[10px] font-black uppercase tracking-widest">{tx('Nahraj fotku', 'Upload a photo')}</div>
      </div>
      <button onClick={fs} className="absolute left-4 top-4 rounded-xl border border-white/40 px-3 py-2 text-[10px] font-black uppercase tracking-widest opacity-40 hover:opacity-100">{tx('Celá obrazovka', 'Fullscreen')}</button>
    </div>
  );
}
