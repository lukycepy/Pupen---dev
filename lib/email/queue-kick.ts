/**
 * Okamžité (fire-and-forget) zpracování e-mailové fronty po zařazení urgentního e-mailu
 * (hesla, reset hesla, bezpečnostní notifikace, přístupy/pozvánky, ověřovací odkazy).
 *
 * - Neblokuje volajícího: jen naplánuje běh a hned se vrátí.
 * - Debounce: více zařazení během krátké chvíle (např. heslo + bezpečnostní upozornění) = jeden běh.
 * - Zámek v procesu: běží max. jeden kick; přijde-li další během běhu, proběhne ještě jednou po dokončení.
 * - Mezi procesy / proti systémovému cronu chrání `email_queue_claim` (FOR UPDATE SKIP LOCKED).
 * - Volá stávající `/api/cron/email-queue` na vlastním portu (stejná logika retry/dead-letter/audit).
 *
 * Vypnutí: `EMAIL_QUEUE_KICK=0`. Jiná cílová adresa: `EMAIL_QUEUE_KICK_URL` (např. http://127.0.0.1:3001).
 */
import { getConfiguredCronSecret } from '@/lib/cron-auth';
import { categoryForEmailKind } from '@/lib/email/sender-names';

const DEBOUNCE_MS = 1500;
const REQUEST_TIMEOUT_MS = 30_000;
const KICK_LIMIT = 10;

const URGENT_KIND_RE = /access|invit|verify|confirm|doi|password|reset|security/;

/** Transakční / bezpečnostní e-maily, které mají odejít hned (ne až s minutovým cronem). */
export function isUrgentEmailKind(kind: unknown) {
  const k = String(kind || '').trim().toLowerCase();
  if (!k) return false;
  const category = categoryForEmailKind(k);
  if (category === 'security' || category === 'trustbox') return true;
  return URGENT_KIND_RE.test(k);
}

type KickState = { timer: ReturnType<typeof setTimeout> | null; running: boolean; rerun: boolean };

// Sdílený stav přes HMR / více instancí modulu v jednom procesu.
const globalStore = globalThis as typeof globalThis & { __pupenEmailQueueKick__?: KickState };
const state: KickState = (globalStore.__pupenEmailQueueKick__ ??= { timer: null, running: false, rerun: false });

function isDisabled() {
  const v = String(process.env.EMAIL_QUEUE_KICK || '').trim().toLowerCase();
  return v === '0' || v === 'false' || v === 'off';
}

function kickBaseUrl() {
  const explicit = String(process.env.EMAIL_QUEUE_KICK_URL || '').trim().replace(/\/+$/, '');
  if (explicit) return explicit;
  const port = Number(process.env.PORT) || 3000;
  return `http://127.0.0.1:${port}`;
}

async function runKick() {
  if (state.running) {
    state.rerun = true;
    return;
  }
  state.running = true;
  state.rerun = false;
  try {
    const secret = await getConfiguredCronSecret();
    if (!secret) return; // bez CRON_SECRET nelze cron endpoint volat → zůstává systémový cron / ruční zpracování
    await fetch(`${kickBaseUrl()}/api/cron/email-queue?limit=${KICK_LIMIT}`, {
      method: 'GET',
      headers: { 'x-cron-secret': secret },
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch(() => null);
  } catch {
    // fire-and-forget: chyby jen ignorujeme, e-mail zůstává ve frontě pro cron
  } finally {
    state.running = false;
    if (state.rerun) scheduleEmailQueueKick();
  }
}

/** Naplánuje (debounced) zpracování fronty. Nikdy nevyhazuje a nečeká na výsledek. */
export function scheduleEmailQueueKick() {
  try {
    if (isDisabled()) return;
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.timer = null;
      void runKick();
    }, DEBOUNCE_MS);
    if (typeof state.timer === 'object' && state.timer && 'unref' in state.timer) state.timer.unref();
  } catch {
    // ignore
  }
}
