'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CameraOff, CheckCircle2, AlertTriangle, XCircle, ScanLine, ShieldAlert, Volume2, VolumeX, Loader2, Download, RefreshCw, WifiOff, Wifi, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useDictionary } from '@/app/context/DictionaryContext';
import type { OfflineManifest, OfflineSyncResult } from '@/lib/tickets/offline-checkin-shared';
import {
  getDeviceId,
  hashTokenForOffline,
  loadManifest,
  loadQueue,
  saveManifest,
  saveQueue,
  searchManifest,
  verifyOffline,
  type QueuedScan,
} from '@/lib/tickets/offline-checkin';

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
  const o = useDictionary().checkinOffline;
  const queryClient = useQueryClient();
  const [manifest, setManifest] = useState<OfflineManifest | null>(null);
  const [queue, setQueue] = useState<QueuedScan[]>([]);
  const [online, setOnline] = useState(true);
  const [forceOffline, setForceOffline] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [offlineMsg, setOfflineMsg] = useState('');
  const [search, setSearch] = useState('');
  const queueRef = useRef<QueuedScan[]>([]);
  const manifestRef = useRef<OfflineManifest | null>(null);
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

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);
  useEffect(() => {
    manifestRef.current = manifest;
  }, [manifest]);

  useEffect(() => {
    if (!eventId) return;
    let alive = true;
    (async () => {
      const [m, q] = await Promise.all([loadManifest(eventId), loadQueue(eventId)]);
      if (!alive) return;
      setManifest(m);
      setQueue(q);
    })();
    return () => {
      alive = false;
    };
  }, [eventId]);

  const offline = forceOffline || !online;

  const downloadManifest = useCallback(async () => {
    if (!eventId) return;
    setOfflineMsg('');
    try {
      const resp = await fetch(`/api/admin/tickets/offline-manifest?eventId=${encodeURIComponent(eventId)}`, { headers: await authHeader(), cache: 'no-store' });
      const json = (await resp.json().catch(() => ({}))) as OfflineManifest & { error?: string };
      if (!resp.ok) throw new Error(json.error || String(resp.status));
      // Lokálně odbavené (dosud neodeslané) skeny zůstávají ve frontě – seznam je nepřepíše.
      await saveManifest(json);
      setManifest(json);
      setOfflineMsg(o.downloaded.replace('{n}', String(json.tickets.length)));
    } catch (e) {
      setOfflineMsg(`${o.downloadFailed}${e instanceof Error && e.message ? ` (${e.message})` : ''}`);
    }
  }, [eventId, o.downloadFailed, o.downloaded]);

  const syncQueue = useCallback(async () => {
    const pending = queueRef.current.filter((q) => !q.synced);
    if (!eventId || !pending.length || syncing) return;
    setSyncing(true);
    try {
      const resp = await fetch('/api/admin/tickets/offline-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ eventId, deviceId: getDeviceId(), scans: pending.map(({ localId, rsvpId, scannedAt }) => ({ localId, rsvpId, scannedAt })) }),
      });
      const json = (await resp.json().catch(() => ({}))) as { results?: OfflineSyncResult[]; error?: string };
      if (!resp.ok) throw new Error(json.error || String(resp.status));
      const byLocal = new Map((json.results || []).map((r) => [r.localId, r]));
      const next = queueRef.current.map((q) => {
        const r = byLocal.get(q.localId);
        return r ? { ...q, synced: r.status !== 'invalid', syncStatus: r.status } : q;
      });
      await saveQueue(eventId, next);
      setQueue(next);
      const m = manifestRef.current;
      if (m) {
        const at = new Map((json.results || []).filter((r) => r.checkedInAt).map((r) => [r.rsvpId, r.checkedInAt as string]));
        const updated = { ...m, tickets: m.tickets.map((tk) => (at.has(tk.rsvpId) && !tk.checkedInAt ? { ...tk, checkedInAt: at.get(tk.rsvpId) as string, checkedInBy: 'offline' } : tk)) };
        await saveManifest(updated);
        setManifest(updated);
      }
      const n = (json.results || []).filter((r) => r.status === 'synced').length;
      const conflicts = (json.results || []).filter((r) => r.status !== 'synced').length;
      setOfflineMsg(o.synced.replace('{n}', String(n)).replace('{c}', String(conflicts)));
      queryClient.invalidateQueries({ queryKey: ['checkin_scan_log', eventId] });
    } catch (e) {
      setOfflineMsg(`${o.syncFailed}${e instanceof Error && e.message ? ` (${e.message})` : ''}`);
    } finally {
      setSyncing(false);
    }
  }, [eventId, o.syncFailed, o.synced, queryClient, syncing]);

  useEffect(() => {
    const update = () => setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    update();
    const goOnline = () => {
      update();
      void syncQueue();
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', update);
    };
  }, [syncQueue]);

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
        case 'transferred':
          return { ...base, tone: 'error', title: o.transferred };
        default:
          return { ...base, tone: 'error', title: t.error, detail: String(json?.error || '') };
      }
    },
    [lang, o.transferred, t],
  );

  const checkOffline = useCallback(
    async (raw: string, rsvpId?: string): Promise<ScanOutcome> => {
      const m = manifestRef.current;
      if (!m) return { tone: 'error', status: 'no_manifest', title: o.noManifest, at: Date.now() };
      const hash = rsvpId ? null : await hashTokenForOffline(raw);
      if (!rsvpId && !hash) return { tone: 'error', status: 'invalid', title: o.noCrypto, at: Date.now() };
      const v = verifyOffline(m, queueRef.current, hash, rsvpId);
      if (v.kind === 'unknown') return { tone: 'error', status: 'invalid', title: t.invalid, detail: o.offlineTag, at: Date.now() };
      if (v.kind === 'transferred') return { tone: 'error', status: 'transferred', title: o.transferred, detail: o.offlineTag, at: Date.now() };
      const ticket: ScanTicket = { name: v.ticket.name, email: v.ticket.email, attendeesCount: v.ticket.attendeesCount, pricingLabel: v.ticket.label };
      if (v.kind === 'duplicate') {
        return { tone: 'error', status: 'duplicate', title: o.duplicate, ticket, detail: `${o.firstEntry}: ${formatTime(v.firstAt, lang)}${v.firstBy ? ` · ${v.firstBy}` : ''}`, at: Date.now() };
      }
      if (v.kind === 'blocked') return { tone: 'error', status: v.status, title: (o.statuses as Record<string, string>)[v.status] || v.status, ticket, detail: o.offlineTag, at: Date.now() };
      const entry: QueuedScan = { localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, rsvpId: v.ticket.rsvpId, scannedAt: new Date().toISOString(), name: v.ticket.name };
      const next = [...queueRef.current, entry];
      queueRef.current = next;
      setQueue(next);
      await saveQueue(m.eventId, next);
      return { tone: 'ok', status: 'offline_checked_in', title: t.valid, ticket, detail: o.queued, at: Date.now() };
    },
    [lang, o, t.invalid, t.valid],
  );

  const submit = useCallback(
    async (raw: string, rsvpId?: string) => {
      const code = String(raw || '').trim();
      if ((!code && !rsvpId) || !eventId || busyRef.current || readOnly) return;
      // Kamera vidí stejný kód v každém snímku → ignorovat opakování do 3 s.
      const now = Date.now();
      if (lastCodeRef.current.code === code && now - lastCodeRef.current.at < 3000) return;
      lastCodeRef.current = { code, at: now };

      busyRef.current = true;
      setBusy(true);
      try {
        if (offline) {
          const result = await checkOffline(code, rsvpId);
          setOutcome(result);
          if (soundRef.current) beep(result.tone);
          setManual('');
          return;
        }
        let resp: Response;
        try {
          resp = await fetch('/api/admin/tickets/check-in', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
            body: JSON.stringify({ eventId, token: rsvpId ? undefined : code, rsvpId, checkedIn: true, source: rsvpId ? 'scanner_search' : cameraOn ? 'scanner_camera' : 'scanner_manual' }),
          });
        } catch (networkError) {
          // Výpadek signálu uprostřed skenování → okamžitě ověřit lokálně.
          if (manifestRef.current) {
            setOnline(false);
            const result = await checkOffline(code, rsvpId);
            setOutcome(result);
            if (soundRef.current) beep(result.tone);
            setManual('');
            return;
          }
          throw networkError;
        }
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
    [cameraOn, checkOffline, describe, eventId, offline, queryClient, readOnly, t.error],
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

      <div className="rounded-2xl border border-stone-200 dark:border-stone-700 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded-xl px-3 py-1 text-xs font-black ${offline ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100' : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100'}`}>
            {offline ? <WifiOff size={14} /> : <Wifi size={14} />} {offline ? o.modeOffline : o.modeOnline}
          </span>
          <button type="button" disabled={!eventId || readOnly || !online} onClick={downloadManifest} className="inline-flex items-center gap-2 rounded-xl border border-stone-300 dark:border-stone-600 px-3 py-2 text-xs font-black text-stone-800 dark:text-stone-100 disabled:opacity-40">
            <Download size={14} /> {o.download}
          </button>
          <button type="button" disabled={!queue.some((q) => !q.synced) || !online || syncing} onClick={() => void syncQueue()} className="inline-flex items-center gap-2 rounded-xl border border-stone-300 dark:border-stone-600 px-3 py-2 text-xs font-black text-stone-800 dark:text-stone-100 disabled:opacity-40">
            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} /> {o.sync} ({queue.filter((q) => !q.synced).length})
          </button>
          <label className="inline-flex items-center gap-2 text-xs font-black text-stone-700 dark:text-stone-200">
            <input type="checkbox" checked={forceOffline} disabled={!manifest} onChange={(e) => setForceOffline(e.target.checked)} /> {o.forceOffline}
          </label>
        </div>
        <div className="text-xs font-bold text-stone-600 dark:text-stone-300">
          {manifest ? o.manifestInfo.replace('{n}', String(manifest.tickets.length)).replace('{at}', formatTime(manifest.generatedAt, lang)) : o.noManifestHint}
        </div>
        {offlineMsg ? <div role="status" className="text-xs font-black text-stone-800 dark:text-stone-100">{offlineMsg}</div> : null}
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onFocus={() => { if (!manifest && online && eventId) void downloadManifest(); }}
            placeholder={o.searchPlaceholder}
            aria-label={o.searchPlaceholder}
            disabled={!eventId || readOnly}
            className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 pl-9 pr-3 py-2 text-sm font-bold placeholder:text-stone-400 dark:placeholder:text-stone-500"
          />
        </div>
        {searchManifest(manifest, search).length ? (
          <ul className="divide-y divide-stone-100 dark:divide-stone-800 text-sm">
            {searchManifest(manifest, search).map((tk) => {
              const done = !!tk.checkedInAt || queue.some((q) => q.rsvpId === tk.rsvpId);
              return (
                <li key={tk.rsvpId} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block font-black text-stone-900 dark:text-stone-100 truncate">{tk.name || tk.email}</span>
                    <span className="block text-xs text-stone-600 dark:text-stone-300 truncate">{tk.email} · {(o.statuses as Record<string, string>)[tk.status] || tk.status}{done ? ` · ${o.alreadyIn}` : ''}</span>
                  </span>
                  <button type="button" disabled={busy || readOnly} onClick={() => { lastCodeRef.current = { code: '', at: 0 }; void submit('', tk.rsvpId); }} className="shrink-0 rounded-xl bg-emerald-700 text-white px-3 py-2 text-xs font-black disabled:opacity-40">
                    {t.check}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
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
