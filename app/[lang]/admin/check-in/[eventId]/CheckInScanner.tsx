'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Camera, CameraOff, CheckCircle2, Search, XCircle } from 'lucide-react';
import FormField from '@/app/components/ui/FormField';
import Notice from '@/app/components/ui/Notice';
import { primaryButtonClass, secondaryButtonClass, smallButtonClass } from '@/app/components/ui/formStyles';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { ApiError, authFetch } from '@/lib/auth-fetch';
import { formatDate } from '@/lib/content';
import { fmt } from '@/lib/format';
import { OFFLINE_MAX_AGE_MS, loadOffline, offlineCheckIn, saveOffline, sha256Hex, type OfflineRow, type OfflineStore } from '@/lib/offline-checkin';
import { describeAnswers, extractMemberCardToken, extractTicketToken, type CheckInResult, type CustomAnswers, type CustomField, type RegistrationStatus } from '@/lib/registrations';

type Row = {
  id: string;
  full_name: string;
  email: string;
  status: RegistrationStatus;
  payment_status: string;
  variable_symbol: string | null;
  custom_answers: CustomAnswers;
  checked_in_at: string | null;
  token_hash?: string;
};
type Counts = { confirmed: number; checked_in: number };
type ListResponse = { items: Row[]; counts: Counts };
type CheckInResponse = { result: CheckInResult; registration: Row | null; counts: Counts };
type Feedback = { result: CheckInResult | 'not_ticket' | 'error'; registration: Row | null; offline?: boolean };

type DetectorLike = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (options: { formats: string[] }) => DetectorLike;

const SAME_CODE_COOLDOWN_MS = 4000;

/**
 * Mobilní QR check-in (EVT-011/013/014). Kamera přes getUserMedia, dekódování lokálně v prohlížeči
 * (nativní BarcodeDetector, jinak knihovna jsQR), nic se neodesílá službám třetích stran (CUST-005).
 * Zelená = platný vstup, oranžová = už odbaveno, červená = neplatná / nezaplacená vstupenka.
 */
/** Zvukové potvrzení u vstupu: krátké pípnutí pro OK, dvě nižší pro zamítnuto / již odbaveno. Bez zvuku (blokace prohlížeče) nic nedělá. */
function beep(ok: boolean) {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const tones = ok ? [880] : [330, 330];
    tones.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.value = 0.08;
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.2);
      o.stop(ctx.currentTime + i * 0.2 + 0.12);
    });
    window.setTimeout(() => void ctx.close(), 800);
  } catch {
    /* zvuk je jen doplněk */
  }
}

export default function CheckInScanner({ eventId, title, startsAt, customFields, canEdit }: { eventId: string; title: string; startsAt: string; customFields: CustomField[]; canEdit: boolean }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.checkIn;
  const queryClient = useQueryClient();
  const listKey = useMemo(() => ['admin', 'check-in', eventId] as const, [eventId]);
  // Živé počítadlo: obnova každých 10 s (víc čteček na jedné akci).
  const list = useQuery({ queryKey: listKey, queryFn: () => authFetch<ListResponse>(`/api/admin/events/${eventId}/check-in`), refetchInterval: 10_000 });
  const [counts, setCounts] = useState<Counts | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [search, setSearch] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastCode = useRef<{ value: string; at: number }>({ value: '', at: 0 });
  const pausedRef = useRef(false);
  // Offline režim (EVT-012): uložený seznam a fronta neodeslaných odbavení.
  const [offline, setOffline] = useState<OfflineStore | null>(null);
  const offlineRef = useRef<OfflineStore | null>(null);
  const syncing = useRef(false);

  const persist = useCallback(
    (store: OfflineStore) => {
      offlineRef.current = store;
      setOffline(store);
      saveOffline(eventId, store);
    },
    [eventId],
  );

  useEffect(() => {
    const stored = loadOffline(eventId);
    offlineRef.current = stored;
    setOffline(stored);
  }, [eventId]);

  // Čerstvý seznam ze serveru přepíše uložený; neodeslaná odbavení v něm zůstanou označená.
  useEffect(() => {
    if (!list.data || !canEdit) return;
    const queue = offlineRef.current?.queue ?? [];
    const rows: OfflineRow[] = list.data.items.map((r) => ({
      id: r.id,
      full_name: r.full_name,
      status: r.status,
      variable_symbol: r.variable_symbol,
      custom_answers: r.custom_answers,
      checked_in_at: r.checked_in_at ?? queue.find((q) => q.registration_id === r.id)?.at ?? null,
      token_hash: r.token_hash ?? '',
    }));
    persist({ savedAt: new Date().toISOString(), rows, queue });
  }, [list.data, canEdit, persist]);

  const sync = useCallback(async () => {
    if (syncing.current || !offlineRef.current?.queue.length) return;
    syncing.current = true;
    try {
      for (const item of [...offlineRef.current.queue]) {
        try {
          await authFetch(`/api/admin/events/${eventId}/check-in`, { method: 'POST', body: JSON.stringify(item) });
        } catch (error) {
          // Odmítnutou položku (neplatný vstup) nemá smysl opakovat; bez spojení se čeká na další pokus.
          if (!(error instanceof ApiError && error.code === 'invalid_input')) break;
        }
        const current = offlineRef.current!;
        persist({ ...current, queue: current.queue.filter((q) => q.registration_id !== item.registration_id) });
      }
      void queryClient.invalidateQueries({ queryKey: listKey });
    } finally {
      syncing.current = false;
    }
  }, [eventId, listKey, persist, queryClient]);

  useEffect(() => {
    const run = () => void sync();
    run();
    window.addEventListener('online', run);
    const timer = setInterval(run, 15_000);
    return () => {
      window.removeEventListener('online', run);
      clearInterval(timer);
    };
  }, [sync]);

  const submitOffline = useCallback(
    async (body: { token: string } | { registration_id: string } | { member_card: string }): Promise<boolean> => {
      const store = offlineRef.current;
      if ('member_card' in body) return false;
      if (!store || Date.now() - Date.parse(store.savedAt) > OFFLINE_MAX_AGE_MS) return false;
      const res = offlineCheckIn(store, 'token' in body ? { hash: await sha256Hex(body.token) } : { id: body.registration_id });
      persist(res.store);
      setFeedback({ result: res.result, registration: res.row ? { ...res.row, email: '', payment_status: '' } : null, offline: true });
      setCounts({ confirmed: res.store.rows.filter((r) => r.status === 'confirmed').length, checked_in: res.store.rows.filter((r) => r.checked_in_at).length });
      beep(res.result === 'ok');
      if ('vibrate' in navigator) navigator.vibrate(res.result === 'ok' ? 80 : [60, 60, 60]);
      return true;
    },
    [persist],
  );

  useEffect(() => {
    if (list.data) setCounts(list.data.counts);
  }, [list.data]);

  const submit = useCallback(
    async (body: { token: string } | { registration_id: string } | { member_card: string }) => {
      if (!canEdit) return;
      setBusy(true);
      pausedRef.current = true;
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine && (await submitOffline(body))) return;
        const res = await authFetch<CheckInResponse>(`/api/admin/events/${eventId}/check-in`, { method: 'POST', body: JSON.stringify(body) });
        setFeedback({ result: res.result, registration: res.registration });
        setCounts(res.counts);
        beep(res.result === 'ok');
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(res.result === 'ok' ? 80 : [60, 60, 60]);
        void queryClient.invalidateQueries({ queryKey: listKey });
      } catch (error) {
        const rejected = error instanceof ApiError && error.code === 'invalid_input';
        // Výpadek spojení (fetch nevrátil odpověď): vyhodnotí se nad uloženým seznamem.
        if (!(error instanceof ApiError) && (await submitOffline(body))) return;
        setFeedback({ result: rejected ? 'invalid' : 'error', registration: null });
      } finally {
        setBusy(false);
      }
    },
    [canEdit, eventId, listKey, queryClient, submitOffline],
  );

  const onCode = useCallback(
    (raw: string) => {
      if (pausedRef.current) return;
      const now = Date.now();
      if (raw === lastCode.current.value && now - lastCode.current.at < SAME_CODE_COOLDOWN_MS) return;
      lastCode.current = { value: raw, at: now };
      const token = extractTicketToken(raw);
      const card = token ? null : extractMemberCardToken(raw);
      if (card) {
        void submit({ member_card: card });
        return;
      }
      if (!token) {
        pausedRef.current = true;
        setFeedback({ result: 'not_ticket', registration: null });
        return;
      }
      void submit({ token });
    },
    [submit],
  );

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOn(false);
  }, []);

  const startCamera = async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(t.cameraUnsupported);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      streamRef.current = stream;
      setCameraOn(true);
    } catch {
      setCameraError(t.cameraError);
    }
  };

  // Smyčka dekódování: ~6 snímků za sekundu stačí a šetří baterii.
  useEffect(() => {
    if (!cameraOn || !videoRef.current || !streamRef.current) return;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    void video.play().catch(() => undefined);
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const Native = (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    const detector = Native ? new Native({ formats: ['qr_code'] }) : null;
    let jsqr: ((data: Uint8ClampedArray, w: number, h: number, o?: { inversionAttempts: 'dontInvert' }) => { data: string } | null) | null = null;
    if (!detector) void import('jsqr').then((m) => (jsqr = m.default));

    const tick = async () => {
      if (cancelled) return;
      try {
        if (!pausedRef.current && video.readyState >= 2 && video.videoWidth) {
          if (detector) {
            const codes = await detector.detect(video);
            if (codes[0]?.rawValue) onCode(codes[0].rawValue);
          } else if (jsqr && canvasRef.current) {
            const canvas = canvasRef.current;
            const scale = Math.min(1, 640 / video.videoWidth);
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsqr(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
              if (code?.data) onCode(code.data);
            }
          }
        }
      } catch {
        // Jednotlivý snímek se nepovedl, zkusí se další.
      }
      timer = setTimeout(() => void tick(), 160);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [cameraOn, onCode]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const next = () => {
    setFeedback(null);
    pausedRef.current = false;
  };

  const q = search.trim().toLowerCase();
  const matches = q.length >= 2 ? (list.data?.items ?? offline?.rows.map((r) => ({ ...r, email: '', payment_status: '' })) ?? []).filter((r) => `${r.full_name} ${r.email} ${r.variable_symbol ?? ''}`.toLowerCase().includes(q)).slice(0, 30) : [];

  return (
    <div className="min-h-screen bg-white px-4 py-6 text-black dark:bg-black dark:text-white">
      <div className="mx-auto max-w-xl space-y-5">
        <Link href={`/${lang}/admin?tab=events`} className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-black hover:text-green-700 dark:text-white dark:hover:text-green-400">
          <ArrowLeft size={14} aria-hidden="true" />
          {t.back}
        </Link>
        <header className="rounded-[2rem] border-2 border-black p-5 dark:border-white">
          <p className="text-xs font-bold uppercase tracking-widest text-green-700 dark:text-green-400">{t.title}</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight">{title}</h1>
          <p className="text-sm font-medium text-stone-600 dark:text-stone-400">{formatDate(startsAt, lang)}</p>
          <p className="mt-3 text-3xl font-extrabold text-green-700 dark:text-green-400" aria-live="polite">
            {counts ? fmt(t.counter, { done: counts.checked_in, total: counts.confirmed }) : '…'}
          </p>
        </header>

        {!canEdit ? <Notice tone="info">{t.readOnly}</Notice> : null}
        {offline?.queue.length ? <Notice tone="info">{fmt(t.queued, { count: offline.queue.length })}</Notice> : null}
        {canEdit && offline ? <p className="text-xs font-medium text-stone-600 dark:text-stone-400">{fmt(t.offlineReady, { time: formatDate(offline.savedAt, lang, { timeStyle: 'short' }) })}</p> : null}

        {canEdit ? (
          <section className="space-y-3 rounded-[2rem] border-2 border-black p-5 dark:border-white">
            <div className="relative overflow-hidden rounded-2xl border-2 border-black bg-black dark:border-white">
              <video ref={videoRef} muted playsInline aria-label={t.videoLabel} className={`aspect-square w-full object-cover ${cameraOn ? '' : 'hidden'}`} />
              {!cameraOn ? <div className="flex aspect-square w-full items-center justify-center text-stone-400"><Camera size={48} aria-hidden="true" /></div> : null}
              {cameraOn ? <div className="pointer-events-none absolute inset-[15%] rounded-2xl border-4 border-green-500/80" aria-hidden="true" /> : null}
            </div>
            <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
            <p className="text-xs font-medium text-stone-600 dark:text-stone-400">{t.cameraHint}</p>
            {cameraError ? <Notice tone="error">{cameraError}</Notice> : null}
            {cameraOn ? (
              <button type="button" className={`${secondaryButtonClass} w-full`} onClick={stopCamera}>
                <CameraOff size={16} aria-hidden="true" />
                {t.stopCamera}
              </button>
            ) : (
              <button type="button" className={`${primaryButtonClass} w-full`} onClick={() => void startCamera()}>
                <Camera size={16} aria-hidden="true" />
                {t.startCamera}
              </button>
            )}
          </section>
        ) : null}

        <section className="space-y-3 rounded-[2rem] border-2 border-black p-5 dark:border-white">
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            <Search size={18} className="text-green-600 dark:text-green-400" aria-hidden="true" />
            {t.manualTitle}
          </h2>
          <FormField label={t.manualSearch} type="search" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" hint={q.length < 2 ? t.manualHint : undefined} />
          {q.length >= 2 && matches.length === 0 ? <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{t.manualEmpty}</p> : null}
          <ul className="space-y-2">
            {matches.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 rounded-xl border-2 border-black px-4 py-3 dark:border-white">
                <div className="min-w-0">
                  <p className="truncate font-bold">{r.full_name}</p>
                  <p className="truncate text-xs text-stone-600 dark:text-stone-400">
                    {dict.taxonomy.registrationStatuses[r.status]}
                    {r.variable_symbol ? ` · VS ${r.variable_symbol}` : ''}
                    {r.checked_in_at ? ` · ${formatDate(r.checked_in_at, lang, { timeStyle: 'short' })}` : ''}
                  </p>
                </div>
                {canEdit ? (
                  <button type="button" className={smallButtonClass} disabled={busy} onClick={() => void submit({ registration_id: r.id })}>
                    {t.checkInButton}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {feedback ? <FeedbackScreen feedback={feedback} customFields={customFields} onNext={next} /> : null}
    </div>
  );
}

function FeedbackScreen({ feedback, customFields, onNext }: { feedback: Feedback; customFields: CustomField[]; onNext: () => void }) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.admin.checkIn;
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => buttonRef.current?.focus(), []);
  const { result, registration } = feedback;
  const tone = result === 'ok' ? 'green' : result === 'already' ? 'orange' : 'red';
  const bg = { green: 'bg-green-600 dark:bg-green-500', orange: 'bg-amber-500 dark:bg-amber-400', red: 'bg-red-600 dark:bg-red-500' }[tone];
  const text = tone === 'green' ? 'text-white dark:text-black' : tone === 'orange' ? 'text-black dark:text-black' : 'text-white dark:text-black';
  const Icon = tone === 'green' ? CheckCircle2 : tone === 'orange' ? AlertTriangle : XCircle;
  const heading = {
    ok: t.resultOk,
    already: fmt(t.resultAlready, { time: registration?.checked_in_at ? formatDate(registration.checked_in_at, lang, { timeStyle: 'short' }) : '' }),
    unpaid: t.resultUnpaid,
    waitlist: t.resultWaitlist,
    cancelled: t.resultCancelled,
    invalid: t.resultInvalid,
    not_ticket: t.resultNotTicket,
    error: t.error,
  }[result];
  const notes = registration ? describeAnswers(customFields, registration.custom_answers ?? {}, lang, dict.eventsPage.registration.yes, dict.eventsPage.registration.no) : [];

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="checkin-result" className={`fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 p-6 text-center ${bg} ${text}`}>
      <Icon size={96} aria-hidden="true" />
      <h2 id="checkin-result" className="text-3xl font-extrabold tracking-tight sm:text-4xl">
        {heading}
      </h2>
      {registration ? <p className="text-2xl font-bold">{registration.full_name}</p> : null}
      {feedback.offline ? <p className="text-sm font-black uppercase tracking-[0.12em]">{t.offlineBadge}</p> : null}
      {notes.length ? (
        <div className="w-full max-w-md rounded-2xl border-2 border-current p-4 text-left">
          <p className="mb-2 text-xs font-black uppercase tracking-[0.12em]">{t.notes}</p>
          <ul className="space-y-1 text-base font-bold">
            {notes.map((n) => (
              <li key={n.label}>
                {n.label}: {n.value}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <button
        ref={buttonRef}
        type="button"
        onClick={onNext}
        className="rounded-2xl border-2 border-current bg-white/20 px-8 py-4 text-sm font-black uppercase tracking-[0.12em] focus:outline-none focus-visible:ring-4 focus-visible:ring-white dark:bg-black/10 dark:focus-visible:ring-black"
      >
        {t.next}
      </button>
    </div>
  );
}
