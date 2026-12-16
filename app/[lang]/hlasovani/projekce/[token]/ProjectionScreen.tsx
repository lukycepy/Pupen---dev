'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Ban, EyeOff, Lock, Maximize, Minimize, PauseCircle, Radio, Users, WifiOff } from 'lucide-react';
import ThemeToggleButton from '@/app/components/ThemeToggleButton';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { VOTING_POLL_MS, type ProjectionPayload } from '@/lib/voting';
import ResultBars, { verdictTone } from '../../../components/voting/ResultBars';

/**
 * Celoobrazovková projekce v poměru 16:9. Vrstva `fixed inset-0` překryje navigaci webu, plátno se škáluje
 * na největší 16:9 obdélník v okně a písmo je v jednotkách kontejneru (cqw), takže vypadá stejně na
 * projektoru i ve sdílené kartě. Data: polling každé 3 s (CUST-005), průběžné výsledky se nikdy nezobrazují.
 */
export default function ProjectionScreen({ token, initial, joinQr }: { token: string; initial: ProjectionPayload | null; joinQr: string }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.projection;
  const [data, setData] = useState<ProjectionPayload | null>(initial);
  const [offline, setOffline] = useState(false);
  const [gone, setGone] = useState(false);
  // Modul voting je skrytý (CUST-001): token platí, ale projekce se nezobrazuje. Po zviditelnění modulu se sama načte.
  const [hidden, setHidden] = useState(initial === null);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`/api/public/voting/projection/${encodeURIComponent(token)}`, { cache: 'no-store' });
        if (cancelled) return;
        if (res.status === 404) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          if (cancelled) return;
          setOffline(false);
          if (body?.error === 'module_hidden') setHidden(true);
          else setGone(true);
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setData((await res.json()) as ProjectionPayload);
        setHidden(false);
        setGone(false);
        setOffline(false);
      } catch {
        if (!cancelled) setOffline(true);
      }
    };
    const id = window.setInterval(() => void tick(), VOTING_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [token]);

  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  const q = data?.question ?? null;
  const quorum = data?.session.quorum_required ?? 0;
  const participants = q?.participants ?? 0;
  const missing = Math.max(0, quorum - participants);
  const sessionTitle = data ? pick(data.session as unknown as Record<string, unknown>, 'title', lang) : '';
  const qIndex = data && q ? data.agenda.findIndex((a) => a.id === q.id) + 1 : 0;
  const btn =
    'inline-flex h-10 w-10 items-center justify-center rounded-xl border-2 border-black bg-white text-black transition hover:border-green-600 hover:bg-green-600 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black';

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-stone-200 dark:bg-stone-900">
      <div className="absolute right-3 top-3 z-10 flex gap-2">
        <button type="button" onClick={toggleFullscreen} className={btn} aria-label={fullscreen ? t.exitFullscreen : t.fullscreen} title={fullscreen ? t.exitFullscreen : t.fullscreen}>
          {fullscreen ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}
        </button>
        <ThemeToggleButton labelToLight={dict.nav.themeToLight} labelToDark={dict.nav.themeToDark} testId="projection-theme-toggle" />
      </div>

      <main
        className="@container relative flex aspect-video w-[min(100vw,177.78vh)] flex-col overflow-hidden bg-white text-black dark:bg-black dark:text-white"
        aria-live="polite"
      >
        <header className="flex items-center justify-between gap-[2cqw] border-b-[0.3cqw] border-black px-[3cqw] py-[1.6cqw] dark:border-white">
          <div className="min-w-0">
            <p className="flex items-center gap-[0.8cqw] text-[1.2cqw] font-black uppercase tracking-[0.2em] text-green-700 dark:text-green-400">
              <Radio className="h-[1.4cqw] w-[1.4cqw]" aria-hidden="true" />
              {t.badge}
            </p>
            <p className="truncate font-[family-name:var(--font-montserrat)] text-[2.2cqw] font-extrabold tracking-tight">{sessionTitle}</p>
          </div>
          {offline ? (
            <p className="flex shrink-0 items-center gap-[0.6cqw] rounded-full border-[0.2cqw] border-red-600 px-[1.2cqw] py-[0.4cqw] text-[1.1cqw] font-black text-red-700 dark:border-red-500 dark:text-red-400" role="status">
              <WifiOff className="h-[1.2cqw] w-[1.2cqw]" aria-hidden="true" />
              {t.offline}
            </p>
          ) : null}
        </header>

        {gone ? (
          <Centered title={t.unavailableTitle} text={t.unavailableText} />
        ) : hidden || !data ? (
          <Centered title={t.hiddenTitle} text={t.hiddenText} />
        ) : data.session.status === 'paused' ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-[2cqw] px-[4cqw] text-center" role="status">
            <PauseCircle className="h-[9cqw] w-[9cqw] text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <p className="font-[family-name:var(--font-montserrat)] text-[6cqw] font-extrabold uppercase leading-none tracking-tight text-amber-700 dark:text-amber-300">{t.pausedTitle}</p>
            {data.session.pause_reason ? <p className="max-w-[80cqw] text-[2.6cqw] font-bold text-black dark:text-white">{data.session.pause_reason}</p> : null}
            <p className="text-[1.6cqw] font-bold text-stone-600 dark:text-stone-300">{t.pausedText}</p>
          </div>
        ) : q && q.status === 'annulled' ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-[2cqw] px-[4cqw] text-center" role="status">
            <Ban className="h-[8cqw] w-[8cqw] text-red-600 dark:text-red-400" aria-hidden="true" />
            <p className="font-[family-name:var(--font-montserrat)] text-[5.4cqw] font-extrabold uppercase leading-none tracking-tight text-red-700 dark:text-red-300">{dict.voting.annulledTitle}</p>
            <p className="max-w-[80cqw] text-[2.6cqw] font-bold text-black dark:text-white">{pick(q as unknown as Record<string, unknown>, 'title', lang)}</p>
            {q.annulled_reason ? <p className="max-w-[80cqw] text-[2.2cqw] font-bold text-stone-700 dark:text-stone-300">{fmt(dict.voting.reasonLine, { reason: q.annulled_reason })}</p> : null}
          </div>
        ) : !q ? (
          <Centered
            title={t.waitingTitle}
            text={data.session.status === 'draft' ? t.draftText : data.session.status === 'closed' ? t.closedText : t.waitingText}
          />
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-[1.6fr_1fr] gap-[2.5cqw] px-[3cqw] pb-[11cqw] pt-[2.2cqw]">
            <section className="flex min-h-0 flex-col">
              <div className="flex flex-wrap items-center gap-[1cqw]">
                <span className="rounded-full border-[0.2cqw] border-black px-[1.2cqw] py-[0.3cqw] text-[1.1cqw] font-black uppercase tracking-[0.12em] dark:border-white">{fmt(t.item, { n: qIndex })}</span>
                <span
                  className={`inline-flex items-center gap-[0.5cqw] rounded-full border-[0.2cqw] px-[1.2cqw] py-[0.3cqw] text-[1.1cqw] font-black uppercase tracking-[0.12em] ${
                    q.is_secret ? 'border-black bg-black text-white dark:border-white dark:bg-white dark:text-black' : 'border-amber-600 text-amber-800 dark:border-amber-400 dark:text-amber-300'
                  }`}
                >
                  {q.is_secret ? <Lock className="h-[1.1cqw] w-[1.1cqw]" aria-hidden="true" /> : <Users className="h-[1.1cqw] w-[1.1cqw]" aria-hidden="true" />}
                  {q.is_secret ? dict.voting.secret : dict.voting.public}
                </span>
                {q.round_number > 1 ? (
                  <span className="rounded-full border-[0.2cqw] border-green-600 px-[1.2cqw] py-[0.3cqw] text-[1.1cqw] font-black uppercase tracking-[0.12em] text-green-700 dark:border-green-400 dark:text-green-300">
                    {fmt(dict.voting.roundLabel, { n: q.round_number })}
                  </span>
                ) : null}
                {q.proposer_name ? <span className="text-[1.2cqw] font-bold text-stone-600 dark:text-stone-300">{fmt(dict.voting.proposedBy, { name: q.proposer_name })}</span> : null}
              </div>
              <h1 className="mt-[1.4cqw] line-clamp-3 font-[family-name:var(--font-montserrat)] text-[3.6cqw] font-extrabold leading-tight tracking-tight">
                {pick(q as unknown as Record<string, unknown>, 'title', lang)}
              </h1>
              <div className="mt-[2cqw] min-h-0 flex-1">
                {q.result ? (
                  <ResultBars question={q} result={q.result} size="xl" />
                ) : (
                  <div className="flex h-full flex-col items-start justify-center gap-[1.2cqw]">
                    <p className="flex items-center gap-[1cqw] text-[2.6cqw] font-black text-green-700 dark:text-green-400">
                      <span className="relative flex h-[1.6cqw] w-[1.6cqw]">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-60 dark:bg-green-400 motion-reduce:animate-none" />
                        <span className="relative inline-flex h-full w-full rounded-full bg-green-600 dark:bg-green-500" />
                      </span>
                      {t.inProgress}
                    </p>
                    <p className="flex items-center gap-[0.8cqw] text-[1.5cqw] font-bold text-stone-600 dark:text-stone-300">
                      <EyeOff className="h-[1.6cqw] w-[1.6cqw]" aria-hidden="true" />
                      {t.hiddenResults}
                    </p>
                  </div>
                )}
              </div>
            </section>

            <aside className="flex min-h-0 flex-col gap-[1.6cqw]">
              <div className="rounded-[2cqw] border-[0.3cqw] border-black p-[2cqw] dark:border-white">
                <p className="text-[1.2cqw] font-black uppercase tracking-[0.14em] text-stone-600 dark:text-stone-300">{t.voted}</p>
                <p className="font-[family-name:var(--font-montserrat)] text-[7cqw] font-extrabold leading-none tabular-nums">
                  {participants}
                  <span className="ml-[1cqw] text-[2.4cqw] font-bold text-stone-500 dark:text-stone-400">{fmt(t.of, { total: data.eligibleCount })}</span>
                </p>
                <p className={`mt-[1cqw] text-[1.4cqw] font-black ${quorum === 0 || missing === 0 ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-300'}`}>
                  {quorum === 0 ? dict.voting.noQuorum : missing === 0 ? `${t.quorumMet} (${quorum})` : fmt(t.quorumMissing, { count: missing })}
                </p>
              </div>
              {q.status === 'open' && q.closes_at ? <ProjectionCountdown closesAt={q.closes_at} /> : null}
              {q.result ? (
                <div className={`rounded-[2cqw] border-[0.3cqw] p-[2cqw] text-center ${verdictTone[q.result.verdict]}`}>
                  <p className="text-[1.2cqw] font-black uppercase tracking-[0.14em] opacity-80">{dict.voting.resultsTitle}</p>
                  <p className="font-[family-name:var(--font-montserrat)] text-[3.6cqw] font-extrabold uppercase leading-tight">{dict.voting.verdicts[q.result.verdict]}</p>
                </div>
              ) : (
                <div className="min-h-0 flex-1 overflow-hidden rounded-[2cqw] border-[0.3cqw] border-black p-[1.6cqw] dark:border-white">
                  <p className="text-[1.1cqw] font-black uppercase tracking-[0.14em] text-stone-600 dark:text-stone-300">{t.agenda}</p>
                  <ol className="mt-[0.8cqw] space-y-[0.4cqw] text-[1.25cqw] font-bold">
                    {data.agenda.slice(0, 8).map((a, i) => (
                      <li key={a.id} className={`truncate ${a.id === q.id ? 'text-green-700 dark:text-green-400' : a.status === 'closed' ? 'text-stone-400 line-through dark:text-stone-600' : ''}`}>
                        {i + 1}. {pick(a as unknown as Record<string, unknown>, 'title', lang)}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </aside>
          </div>
        )}
        {joinQr && q && q.status === 'open' ? (
          <figure className="absolute bottom-[1.5cqw] left-[3cqw] flex items-center gap-[1cqw]">
            {/* eslint-disable-next-line @next/next/no-img-element -- lokálně vygenerované data URI */}
            <img src={joinQr} alt={t.joinQrAlt} className="h-[9cqw] w-[9cqw] rounded-[0.8cqw] border-[0.3cqw] border-black bg-white dark:border-white" />
            <figcaption className="text-[1.3cqw] font-black uppercase tracking-[0.12em]">{t.joinQr}</figcaption>
          </figure>
        ) : null}
      </main>
    </div>
  );
}

function Centered({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-[1.4cqw] px-[4cqw] text-center">
      <p className="font-[family-name:var(--font-montserrat)] text-[4.4cqw] font-extrabold tracking-tight">{title}</p>
      <p className="text-[2cqw] font-bold text-stone-600 dark:text-stone-300">{text}</p>
    </div>
  );
}

/** Odpočet do konce časového okna bodu (VOT-007). Hodiny klienta, přesnost na sekundy stačí. */
function ProjectionCountdown({ closesAt }: { closesAt: string }) {
  const t = useDictionary().votingPage;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const left = Math.max(0, Math.floor((Date.parse(closesAt) - now) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  const text = `${pad(Math.floor(left / 3600))}:${pad(Math.floor((left % 3600) / 60))}:${pad(left % 60)}`;
  return (
    <div className="rounded-[2cqw] border-[0.3cqw] border-black p-[2cqw] dark:border-white">
      <p className="text-[1.2cqw] font-black uppercase tracking-[0.14em] text-stone-600 dark:text-stone-300">{left > 0 ? fmt(t.closesIn, { time: '' }).trim() : t.windowEnded}</p>
      {left > 0 ? <p className="font-[family-name:var(--font-montserrat)] text-[4cqw] font-extrabold leading-none tabular-nums">{text}</p> : null}
    </div>
  );
}
