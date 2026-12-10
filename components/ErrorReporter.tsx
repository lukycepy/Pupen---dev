'use client';

import { useEffect } from 'react';
import { isBrowserNoiseMessage, isRecoverableHydrationError } from '@/lib/logs/browser-noise';

/** URL bez hash fragmentu (může obsahovat access_token z recovery odkazu). */
function reportUrl() {
  try {
    return `${window.location.origin}${window.location.pathname}${window.location.search}`;
  } catch {
    return '';
  }
}

type ReporterWindow = Window & { __pupenErrorReporterInstalled?: boolean };

const DEDUPE_WINDOW_MS = 30_000;
const MAX_REPORTS_PER_PAGE = 20;
const recent = new Map<string, number>();
let reportedCount = 0;

/** Stejné hlášení (zpráva + URL) se v rámci 30 s pošle jen jednou; na stránku max. 20 hlášení. */
function shouldReport(message: string) {
  const now = Date.now();
  const key = `${message.slice(0, 300)}|${reportUrl()}`;
  const last = recent.get(key);
  if (last && now - last < DEDUPE_WINDOW_MS) return false;
  if (reportedCount >= MAX_REPORTS_PER_PAGE) return false;
  recent.set(key, now);
  reportedCount += 1;
  return true;
}

function send(level: 'error' | 'warning', message: string, stack: string | null) {
  if (!shouldReport(message)) return;
  fetch('/api/log/error', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({ level, message, stack, url: reportUrl(), user_agent: navigator.userAgent }),
  }).catch((err) => {
    // V produkci tiše ignorujeme – chybu už zpracoval Sentry (instrumentation-client).
    if (process.env.NODE_ENV !== 'production') console.error('Failed to report error:', err);
  });
}

async function maybeRecoverFromChunkError(message: string) {
  if (!/(ChunkLoadError|Loading chunk|CSS chunk)/i.test(message)) return false;
  try {
    if (window.sessionStorage.getItem('chunk-recover') === '1') return false;
    window.sessionStorage.setItem('chunk-recover', '1');
  } catch {}
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {}
  try {
    window.location.reload();
  } catch {}
  return true;
}

function handle(message: string, stack: string | null) {
  const msg = String(message || '').trim();
  if (!msg || isBrowserNoiseMessage(msg)) return;
  void maybeRecoverFromChunkError(msg);
  // Obnovitelná hydratace (React stránku sám překreslí) → varování, ne „pád“ aplikace.
  send(isRecoverableHydrationError(msg) ? 'warning' : 'error', msg, stack);
}

/**
 * Hlášení klientských chyb do error_logs. Připojuje se v kořenovém layoutu (app/layout.tsx);
 * globální příznak brání dvojí registraci posluchačů (dřív byl komponent i v app/[lang]/layout.tsx,
 * takže se každá chyba zapsala dvakrát).
 */
export function ErrorReporter() {
  useEffect(() => {
    const w = window as ReporterWindow;
    if (w.__pupenErrorReporterInstalled) return;
    w.__pupenErrorReporterInstalled = true;

    const handleError = (event: ErrorEvent) => {
      handle(event.message || String(event.error?.message || ''), event.error?.stack || null);
    };
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason as { message?: unknown; stack?: unknown; name?: unknown } | null | undefined;
      // Zrušené fetch/navigace (AbortError) nejsou chyby aplikace.
      if (reason && reason.name === 'AbortError') return;
      const msg = String(reason?.message || event.reason || 'Unhandled Promise Rejection');
      handle(msg, reason?.stack ? String(reason.stack) : null);
    };

    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => {
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      w.__pupenErrorReporterInstalled = false;
    };
  }, []);

  return null;
}
