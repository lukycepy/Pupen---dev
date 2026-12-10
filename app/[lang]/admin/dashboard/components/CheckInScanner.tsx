'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CameraOff, CheckCircle2, AlertTriangle, XCircle, ScanLine, ShieldAlert, Volume2, VolumeX, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';

/**
 * Pořadatelská čtečka vstupenek (QRTab).
 * - kamera přes BarcodeDetector (Chrome/Edge/Android, Safari 17+), jinak ruční zadání / USB čtečka (chová se jako klávesnice),
 * - okamžitá vizuální + zvuková odezva (Web Audio) + vibrace,
 * - kód se posílá na server BEZE ZMĚNY (včetně HMAC podpisu) – ověření podpisu a anti-fraud dělá /api/admin/tickets/check-in.
 */

type Lang = 'cs' | 'en';

type ScanTicket = {
  name?: string;
  email?: string;
  eventTitle?: string;
  eventDate?: string | null;
  pricingLabel?: string | null;
  attendeesCount?: number;
  firstCheckedInAt?: string | null;
  firstCheckedInBy?: string | null;
};

type ScanOutcome = {
  tone: 'ok' | 'warn' | 'error';
  status: string;
  title: string;
  detail?: string;
  ticket?: ScanTicket;
  suspicious?: boolean;
  at: number;
};

type ScanLogRow = {
  id: string;
  created_at: string;
  result: string;
  signature: string | null;
  scanned_by_email: string | null;
  suspicious: boolean;
};

const T = {
  cs: {
    title: 'Odbavení vstupenek',
    subtitle: 'Naskenujte QR kód vstupenky kamerou nebo zadejte kód ručně.',
    event: 'Akce',
    chooseEvent: 'Vyberte akci…',
    startCamera: 'Spustit kameru',
    stopCamera: 'Vypnout kameru',
    noDetector: 'Tento prohlížeč neumí číst QR z kamery. Použijte ruční zadání nebo USB čtečku.',
    noCamera: 'Kamera není dostupná (oprávnění nebo HTTPS).',
    manual: 'Kód vstupenky / obsah QR',
    check: 'Odbavit',
    sound: 'Zvuk',
    valid: 'Platná vstupenka',
    already: 'Již odbaveno',
    invalid: 'Neplatná vstupenka',
    invalidSig: 'Padělaný nebo poškozený QR kód',
    wrongEvent: 'Vstupenka na jinou akci',
    cancelled: 'Zrušená vstupenka',
    expired: 'Rezervace vypršela',
    awaiting: 'Čeká na platbu',
    waitlist: 'Čekací listina – není vstupenka',
    rateLimited: 'Příliš mnoho skenů – zpomalte',
    error: 'Chyba čtečky',
    checkedInBy: 'Odbavil(a)',
    at: 'v',
    suspicious: 'Podezřelé: opakované skenování stejného kódu',
    people: 'osob',
    stats: 'Odbaveno',
    recent: 'Poslední pokusy',
    noRecent: 'Zatím žádné skeny.',
    readOnly: 'Nemáte oprávnění k úpravám – čtečka je jen pro náhled.',
    results: {
      checked_in: 'odbaveno',
      already_checked_in: 'opakovaně',
      invalid: 'neplatná',
      invalid_signature: 'špatný podpis',
      wrong_event: 'jiná akce',
      cancelled: 'zrušená',
      expired: 'vypršela',
      awaiting_payment: 'nezaplaceno',
      waitlist: 'waitlist',
      rate_limited: 'rate-limit',
      unchecked: 'vráceno',
    } as Record<string, string>,
  },
  en: {
    title: 'Ticket check-in',
    subtitle: 'Scan the ticket QR code with the camera or enter the code manually.',
    event: 'Event',
    chooseEvent: 'Choose an event…',
    startCamera: 'Start camera',
    stopCamera: 'Stop camera',
    noDetector: 'This browser cannot read QR codes from the camera. Use manual entry or a USB scanner.',
    noCamera: 'Camera unavailable (permission or HTTPS).',
    manual: 'Ticket code / QR content',
    check: 'Check in',
    sound: 'Sound',
    valid: 'Valid ticket',
    already: 'Already checked in',
    invalid: 'Invalid ticket',
    invalidSig: 'Forged or damaged QR code',
    wrongEvent: 'Ticket for a different event',
    cancelled: 'Cancelled ticket',
    expired: 'Reservation expired',
    awaiting: 'Awaiting payment',
    waitlist: 'Waitlist – not a ticket',
    rateLimited: 'Too many scans – slow down',
    error: 'Scanner error',
    checkedInBy: 'Checked in by',
    at: 'at',
    suspicious: 'Suspicious: the same code is being scanned repeatedly',
    people: 'people',
    stats: 'Checked in',
    recent: 'Recent attempts',
    noRecent: 'No scans yet.',
    readOnly: 'You do not have edit permission – the scanner is view-only.',
    results: {
      checked_in: 'checked in',
      already_checked_in: 'repeat',
      invalid: 'invalid',
      invalid_signature: 'bad signature',
      wrong_event: 'other event',
      cancelled: 'cancelled',
      expired: 'expired',
      awaiting_payment: 'unpaid',
      waitlist: 'waitlist',
      rate_limited: 'rate limit',
      unchecked: 'undone',
    } as Record<string, string>,
  },
} as const;

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Unauthorized');
  return { Authorization: `Bearer ${token}` };
}

let audioCtx: AudioContext | null = null;
function beep(kind: 'ok' | 'warn' | 'error') {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    const ctx = audioCtx;
    const pattern: Array<[number, number]> =
      kind === 'ok' ? [[880, 0.09], [1320, 0.12]] : kind === 'warn' ? [[520, 0.15], [520, 0.15]] : [[220, 0.45]];
    let t = ctx.currentTime;
    for (const [freq, dur] of pattern) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'error' ? 'square' : 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
      t += dur + 0.06;
    }
    navigator.vibrate?.(kind === 'ok' ? 80 : kind === 'warn' ? [60, 60, 60] : [250]);
  } catch {}
}

function formatTime(value: string | null | undefined, lang: Lang) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { hour: '2-digit', minute: '2-digit', second: '2-digit', day: 'numeric', month: 'numeric' });
}

type ScannerEvent = { id: string; title: string; title_en?: string | null; date: string | null };

/**
 * `events` = pevný seznam akcí (čtečka v /clen pro organizátory a dobrovolníky bez admin práv – API
 * check-in i scan-log je pustí jen k akcím, které smějí odbavovat). Bez něj se načtou akce z DB jako dřív.
 */
export default function CheckInScanner({ lang, readOnly = false, events: eventsOverride }: { lang: Lang; readOnly?: boolean; events?: ScannerEvent[] }) {
  const t = T[lang];
  const queryClient = useQueryClient();
  const [eventId, setEventId] = useState('');
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraMsg, setCameraMsg] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busyRef = useRef(false);
  const lastCodeRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const soundRef = useRef(true);

  useEffect(() => {
    soundRef.current = soundOn;
  }, [soundOn]);

  const { data: loadedEvents = [] } = useQuery({
    queryKey: ['checkin_scanner_events'],
    enabled: !eventsOverride,
    queryFn: async () => {
      const since = new Date(Date.now() - 60 * 24 * 3600_000).toISOString();
      const { data } = await supabase
        .from('events')
        .select('id, title, title_en, date')
        .gte('date', since)
        .order('date', { ascending: true })
        .limit(100);
      return (data || []) as ScannerEvent[];
    },
  });
  const events = eventsOverride || loadedEvents;

  // Výchozí volba: nejbližší akce od dneška (nebo poslední proběhlá).
  useEffect(() => {
    if (eventId || events.length === 0) return;
    const now = Date.now() - 12 * 3600_000;
    const upcoming = events.find((e) => e.date && new Date(e.date).getTime() >= now);
    setEventId((upcoming || events[events.length - 1]).id);
  }, [eventId, events]);

  const { data: log } = useQuery({
    queryKey: ['checkin_scan_log', eventId],
    enabled: !!eventId,
    refetchInterval: 15_000,
    queryFn: async () => {
      const resp = await fetch(`/api/admin/tickets/scan-log?eventId=${encodeURIComponent(eventId)}`, { headers: await authHeader() });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) return null;
      return json as { attempts: ScanLogRow[]; summary: Record<string, number>; checkedIn: number; confirmedTickets: number };
    },
  });

  const describe = useCallback(
    (status: string, json: Record<string, any>): ScanOutcome => {
      const ticket = (json?.ticket || undefined) as ScanTicket | undefined;
      const base = { status, ticket, suspicious: json?.suspicious === true, at: Date.now() };
      switch (status) {
        case 'checked_in':
          return { ...base, tone: 'ok', title: t.valid };
        case 'already_checked_in':
          return {
            ...base,
            tone: 'warn',
            title: t.already,
            detail: ticket?.firstCheckedInAt
              ? `${t.checkedInBy}: ${ticket.firstCheckedInBy || '—'} ${t.at} ${formatTime(ticket.firstCheckedInAt, lang)}`
              : undefined,
          };
        case 'invalid_signature':
          return { ...base, tone: 'error', title: t.invalidSig };
        case 'wrong_event':
          return {
            ...base,
            tone: 'error',
            title: t.wrongEvent,
            detail: ticket?.eventTitle ? `${ticket.eventTitle}${ticket.eventDate ? ` · ${formatTime(ticket.eventDate, lang)}` : ''}` : undefined,
          };
        case 'cancelled':
          return { ...base, tone: 'error', title: t.cancelled };
        case 'expired':
          return { ...base, tone: 'error', title: t.expired };
        case 'awaiting_payment':
          return { ...base, tone: 'warn', title: t.awaiting };
        case 'waitlist':
          return { ...base, tone: 'error', title: t.waitlist };
        case 'rate_limited':
          return { ...base, tone: 'warn', title: t.rateLimited };
        case 'invalid':
          return { ...base, tone: 'error', title: t.invalid };
        default:
          return { ...base, tone: 'error', title: t.error, detail: String(json?.error || '') };
      }
    },
    [lang, t],
  );

  const submit = useCallback(
    async (raw: string) => {
      const code = String(raw || '').trim();
      if (!code || !eventId || busyRef.current || readOnly) return;
      // Kamera vidí stejný kód v každém snímku → ignorovat opakování do 3 s.
      const now = Date.now();
      if (lastCodeRef.current.code === code && now - lastCodeRef.current.at < 3000) return;
      lastCodeRef.current = { code, at: now };

      busyRef.current = true;
      setBusy(true);
      try {
        const resp = await fetch('/api/admin/tickets/check-in', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
          body: JSON.stringify({ eventId, token: code, checkedIn: true, source: cameraOn ? 'scanner_camera' : 'scanner_manual' }),
        });
        const json = await resp.json().catch(() => ({}));
        const status = String(json?.status || (resp.ok ? 'checked_in' : 'error'));
        const result = describe(status, json);
        setOutcome(result);
        if (soundRef.current) beep(result.tone);
        setManual('');
      } catch (error) {
        const result: ScanOutcome = { tone: 'error', status: 'error', title: t.error, detail: error instanceof Error ? error.message : '', at: Date.now() };
        setOutcome(result);
        if (soundRef.current) beep('error');
      } finally {
        busyRef.current = false;
        setBusy(false);
        queryClient.invalidateQueries({ queryKey: ['checkin_scan_log', eventId] });
        queryClient.invalidateQueries({ queryKey: ['attendees', eventId] });
      }
    },
    [cameraOn, describe, eventId, queryClient, readOnly, t.error],
  );

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    if (!cameraOn) {
      stopCamera();
      return;
    }
    let cancelled = false;
    let raf = 0;
    setCameraMsg(null);

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
        if (!Detector) {
          setCameraMsg(t.noDetector);
          return;
        }
        const detector = new Detector({ formats: ['qr_code'] });
        const tick = async () => {
          if (cancelled) return;
          const v = videoRef.current;
          if (v && v.readyState >= 2 && !busyRef.current) {
            try {
              const codes = await detector.detect(v);
              const value = codes?.[0]?.rawValue;
              if (value) await submit(value);
            } catch {}
          }
          raf = window.requestAnimationFrame(tick);
        };
        raf = window.requestAnimationFrame(tick);
      } catch {
        setCameraMsg(t.noCamera);
        setCameraOn(false);
      }
    })();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      stopCamera();
    };
  }, [cameraOn, stopCamera, submit, t.noCamera, t.noDetector]);

  const toneClasses = useMemo(() => {
    if (!outcome) return '';
    if (outcome.tone === 'ok') return 'bg-emerald-600 text-white border-emerald-700';
    if (outcome.tone === 'warn') return 'bg-amber-400 text-stone-950 border-amber-500';
    return 'bg-red-600 text-white border-red-700';
  }, [outcome]);

  const Icon = outcome?.tone === 'ok' ? CheckCircle2 : outcome?.tone === 'warn' ? AlertTriangle : XCircle;

  return (
    <section className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-[2rem] p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-xl font-black text-stone-900 dark:text-white flex items-center gap-2">
            <ScanLine className="text-emerald-600" size={22} />
            {t.title}
          </h3>
          <p className="text-sm text-stone-500 font-medium">{t.subtitle}</p>
        </div>
        {log ? (
          <div className="text-right">
            <div className="text-xs font-black uppercase tracking-widest text-stone-400">{t.stats}</div>
            <div className="text-2xl font-black text-emerald-600">
              {log.checkedIn}
              <span className="text-stone-400 text-base"> / {log.confirmedTickets}</span>
            </div>
          </div>
        ) : null}
      </div>

      {readOnly ? <div className="rounded-2xl bg-stone-100 dark:bg-stone-800 p-3 text-sm font-bold text-stone-600">{t.readOnly}</div> : null}

      <div className="grid gap-3 md:grid-cols-[1fr_auto_auto]">
        <label className="block">
          <span className="sr-only">{t.event}</span>
          <select
            value={eventId}
            onChange={(e) => {
              setEventId(e.target.value);
              setOutcome(null);
            }}
            className="w-full rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 px-4 py-3 font-bold"
          >
            <option value="">{t.chooseEvent}</option>
            {events.map((e) => (
              <option key={e.id} value={e.id}>
                {(lang === 'en' && e.title_en) || e.title} {e.date ? `· ${new Date(e.date).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ')}` : ''}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!eventId || readOnly}
          onClick={() => setCameraOn((v) => !v)}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-stone-900 text-white px-5 py-3 font-black disabled:opacity-40"
        >
          {cameraOn ? <CameraOff size={18} /> : <Camera size={18} />}
          {cameraOn ? t.stopCamera : t.startCamera}
        </button>
        <button
          type="button"
          onClick={() => setSoundOn((v) => !v)}
          aria-pressed={soundOn}
          className="inline-flex items-center justify-center gap-2 rounded-2xl border border-stone-200 dark:border-stone-700 px-4 py-3 font-black"
        >
          {soundOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
          {t.sound}
        </button>
      </div>

      {cameraOn ? (
        <div className="relative overflow-hidden rounded-3xl bg-black aspect-video max-h-[360px]">
          <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-8 rounded-3xl border-4 border-white/70" />
        </div>
      ) : null}
      {cameraMsg ? <div className="text-sm font-bold text-amber-700">{cameraMsg}</div> : null}

      <form
        className="flex flex-col gap-3 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          lastCodeRef.current = { code: '', at: 0 };
          void submit(manual);
        }}
      >
        <input
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          placeholder={t.manual}
          aria-label={t.manual}
          autoComplete="off"
          spellCheck={false}
          disabled={!eventId || readOnly}
          className="flex-1 rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 px-4 py-3 font-mono font-bold tracking-wider"
        />
        <button
          type="submit"
          disabled={!eventId || !manual.trim() || busy || readOnly}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 text-white px-6 py-3 font-black disabled:opacity-40"
        >
          {busy ? <Loader2 className="animate-spin" size={18} /> : <CheckCircle2 size={18} />}
          {t.check}
        </button>
      </form>

      {outcome ? (
        <div role="status" aria-live="assertive" className={`rounded-3xl border-2 p-5 ${toneClasses}`}>
          <div className="flex items-start gap-3">
            <Icon size={36} className="shrink-0" />
            <div className="min-w-0">
              <div className="text-2xl font-black leading-tight">{outcome.title}</div>
              {outcome.ticket?.name ? (
                <div className="mt-1 text-lg font-black break-words">
                  {outcome.ticket.name}
                  {outcome.ticket.attendeesCount && outcome.ticket.attendeesCount > 1 ? ` · ${outcome.ticket.attendeesCount} ${t.people}` : ''}
                </div>
              ) : null}
              {outcome.ticket?.pricingLabel ? <div className="text-sm font-bold opacity-90">{outcome.ticket.pricingLabel}</div> : null}
              {outcome.detail ? <div className="mt-1 text-sm font-bold opacity-90 break-words">{outcome.detail}</div> : null}
              {outcome.suspicious ? (
                <div className="mt-2 inline-flex items-center gap-2 rounded-xl bg-black/20 px-3 py-1 text-sm font-black">
                  <ShieldAlert size={16} /> {t.suspicious}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <div>
        <div className="text-xs font-black uppercase tracking-widest text-stone-400 mb-2">{t.recent}</div>
        {log?.attempts?.length ? (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800 text-sm">
            {log.attempts.slice(0, 12).map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-2">
                <span className="font-mono text-xs text-stone-500">{formatTime(row.created_at, lang)}</span>
                <span
                  className={`font-black ${
                    row.result === 'checked_in' ? 'text-emerald-600' : row.result === 'already_checked_in' ? 'text-amber-600' : 'text-red-600'
                  }`}
                >
                  {t.results[row.result] || row.result}
                  {row.suspicious ? ' ⚠️' : ''}
                </span>
                <span className="truncate text-xs text-stone-500 max-w-[45%]">{row.scanned_by_email || ''}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-sm text-stone-400 font-medium">{t.noRecent}</div>
        )}
      </div>
    </section>
  );
}
