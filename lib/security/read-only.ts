/**
 * Krizový Read-Only režim (Vlna 1, Blok B).
 *
 * Jediný zdroj pravdy je DB funkce `public.security_read_only_status()` (zohledňuje i plánované
 * zapnutí/vypnutí). Modul záměrně nepoužívá supabase-js, aby šel importovat i z `proxy.ts`.
 *
 * - `proxy.ts` volá `readOnlyGuardResponse()` pro každý požadavek na `/api/**` a při aktivním
 *   režimu vrací 503 na mutace (POST/PUT/PATCH/DELETE).
 * - Výjimky: `/api/auth/**` (přihlášení, security log) a endpointy pro vypnutí režimu.
 * - DB vrstvu (přímé zápisy z prohlížeče přes Supabase SDK jako anon/authenticated – i superadmin) chrání
 *   trigger `enforce_read_only_mode()` + funkce `is_read_only_active()` (migrations/sandbox/02_wave1_fixes.sql)
 *   a restriktivní RLS politiky `read_only_block_*` (01_wave1_core_security.sql).
 * - Plánované okno (`auto_enable_at` → `auto_disable_at`) se vyhodnocuje i lokálně podle aktuálního času,
 *   takže cache stavu nezpůsobí zpoždění na hranici okna.
 */

export type ReadOnlyStatus = {
  active: boolean;
  manual: boolean;
  /** Plánované okno teprve začne (auto_enable_at v budoucnu). */
  scheduled: boolean;
  reason_cs: string | null;
  reason_en: string | null;
  enabled_at: string | null;
  enabled_by: string | null;
  auto_enable_at: string | null;
  auto_disable_at: string | null;
  source: string | null;
};

/** Veřejně bezpečná podmnožina stavu (bez `enabled_by`). `next_change_at` = kdy se stav příště změní (pro banner). */
export type PublicReadOnlyStatus = Pick<ReadOnlyStatus, 'active' | 'reason_cs' | 'reason_en' | 'enabled_at' | 'auto_disable_at'> & {
  next_change_at: string | null;
};

type CacheEntry = { status: ReadOnlyStatus; atMs: number };

const CACHE_KEY = '__PUPEN_READ_ONLY_CACHE__';
const CACHE_TTL_MS = 10_000;
const ERROR_CACHE_TTL_MS = 3_000;
const STATUS_TIMEOUT_MS = 1500;

export const READ_ONLY_MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Cesty, které Read-Only režim nikdy neblokuje (prefixové shody). */
export const READ_ONLY_EXEMPT_API_PREFIXES = [
  '/api/auth/',
  // Superadmin: zapnutí/vypnutí režimu z Pupen Control
  '/api/admin/security/read-only',
  // Nouzové/automatické přepnutí (CRON_SECRET), např. z monitoringu
  '/api/security/read-only/emergency',
] as const;

export const INACTIVE_READ_ONLY_STATUS: ReadOnlyStatus = {
  active: false,
  manual: false,
  scheduled: false,
  reason_cs: null,
  reason_en: null,
  enabled_at: null,
  enabled_by: null,
  auto_enable_at: null,
  auto_disable_at: null,
  source: null,
};

function str(v: unknown) {
  const s = typeof v === 'string' ? v.trim() : '';
  return s || null;
}

function ms(v: string | null) {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/**
 * Stejná logika jako SQL `public.is_read_only_active()`: ruční zapnutí NEBO začátek plánovaného okna,
 * dokud neuplyne automatické vypnutí.
 */
export function evaluateReadOnlyStatus(s: ReadOnlyStatus, nowMs = Date.now()): ReadOnlyStatus {
  const enableAt = ms(s.auto_enable_at);
  const disableAt = ms(s.auto_disable_at);
  const started = s.manual || (enableAt !== null && nowMs >= enableAt);
  const notEnded = disableAt === null || nowMs < disableAt;
  const active = started && notEnded;
  const scheduled = !active && enableAt !== null && enableAt > nowMs;
  return { ...s, active, scheduled };
}

export function normalizeReadOnlyStatus(raw: unknown): ReadOnlyStatus {
  const r = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null | undefined;
  if (!r || typeof r !== 'object') return { ...INACTIVE_READ_ONLY_STATUS };
  return {
    active: r.active === true,
    manual: r.manual === true,
    scheduled: r.scheduled === true,
    reason_cs: str(r.reason_cs),
    reason_en: str(r.reason_en),
    enabled_at: str(r.enabled_at),
    enabled_by: str(r.enabled_by),
    auto_enable_at: str(r.auto_enable_at),
    auto_disable_at: str(r.auto_disable_at),
    source: str(r.source),
  };
}

export function toPublicReadOnlyStatus(s: ReadOnlyStatus): PublicReadOnlyStatus {
  return {
    active: s.active,
    reason_cs: s.active ? s.reason_cs : null,
    reason_en: s.active ? s.reason_en : null,
    enabled_at: s.active ? s.enabled_at : null,
    auto_disable_at: s.active ? s.auto_disable_at : null,
    next_change_at: s.active ? s.auto_disable_at : s.scheduled ? s.auto_enable_at : null,
  };
}

function getCache(): CacheEntry | null {
  return ((globalThis as Record<string, unknown>)[CACHE_KEY] as CacheEntry | null) || null;
}

function setCache(entry: CacheEntry | null) {
  (globalThis as Record<string, unknown>)[CACHE_KEY] = entry;
}

/** Po změně režimu v tomto procesu; jiné procesy se srovnají do CACHE_TTL_MS. */
export function invalidateReadOnlyCache() {
  setCache(null);
}

/**
 * Stav režimu přes PostgREST RPC (service role). Fail-open: nedostupná DB nesmí zablokovat web
 * (zápisy by v takové situaci stejně selhaly).
 */
export async function getReadOnlyStatus(opts?: { fresh?: boolean }): Promise<ReadOnlyStatus> {
  const now = Date.now();
  const cached = getCache();
  if (!opts?.fresh && cached && now - cached.atMs < CACHE_TTL_MS) return evaluateReadOnlyStatus(cached.status, now);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) return { ...INACTIVE_READ_ONLY_STATUS };

  const res = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/rpc/security_read_only_status`, {
    method: 'POST',
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: '{}',
    cache: 'no-store',
    signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
  }).catch(() => null);

  if (!res || !res.ok) {
    // Krátce podržíme poslední známý stav, jinak fail-open.
    const fallback = cached?.status || { ...INACTIVE_READ_ONLY_STATUS };
    setCache({ status: fallback, atMs: now - CACHE_TTL_MS + ERROR_CACHE_TTL_MS });
    return evaluateReadOnlyStatus(fallback, now);
  }

  const status = evaluateReadOnlyStatus(normalizeReadOnlyStatus(await res.json().catch(() => null)), now);
  setCache({ status, atMs: now });
  return status;
}

export function isReadOnlyExemptPath(pathname: string) {
  const p = String(pathname || '');
  return READ_ONLY_EXEMPT_API_PREFIXES.some((prefix) => {
    const base = prefix.replace(/\/$/, '');
    return p === base || p.startsWith(`${base}/`);
  });
}

export function isReadOnlyBlockedRequest(method: string, pathname: string) {
  return READ_ONLY_MUTATION_METHODS.has(String(method || '').toUpperCase()) && pathname.startsWith('/api/') && !isReadOnlyExemptPath(pathname);
}

export function readOnlyErrorBody(status: ReadOnlyStatus) {
  return {
    error: 'Web je v krizovém režimu jen pro čtení – změny jsou dočasně vypnuté. / The site is in emergency read-only mode – changes are temporarily disabled.',
    code: 'READ_ONLY',
    read_only: toPublicReadOnlyStatus(status),
  };
}

/**
 * Sdílený guard: vrátí 503 Response, pokud má být požadavek zablokován, jinak null.
 * Lze použít v proxy i přímo v route handleru (`const blocked = await readOnlyGuardResponse(req); if (blocked) return blocked;`).
 */
export async function readOnlyGuardResponse(req: Request): Promise<Response | null> {
  const pathname = new URL(req.url).pathname;
  if (!isReadOnlyBlockedRequest(req.method, pathname)) return null;
  const status = await getReadOnlyStatus();
  if (!status.active) return null;
  return new Response(JSON.stringify(readOnlyErrorBody(status)), {
    status: 503,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'retry-after': '120',
      'x-pupen-read-only': '1',
    },
  });
}
