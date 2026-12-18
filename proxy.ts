import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_BLOCK_PAGE, renderBlockPage, type BlockPageSettings } from '@/lib/block-page';
import { loadBlockPageConfig } from '@/lib/block-page-server';
import { getClientIp, isValidIpOrCidr } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { renderMaintenancePage } from '@/lib/maintenance-page';
import { SITE_KEYS, maintenanceExempt, parseMaintenance, parseReadonly, readonlyExempt, type MaintenanceSettings } from '@/lib/site-settings';
import cs from '@/dictionaries/cs.json';

/**
 * Next 16 proxy (middleware):
 * 1. IP whitelist sandboxu (CUST-003): jen na sandbox nasazení a jen když je whitelist zapnutý v adminu
 *    (`site_settings.sandbox.ip_whitelist`). Seznam adres se nečte přímo: proxy volá DB funkci
 *    `check_sandbox_ip`, která vrací jen ano/ne. Výsledek se na 30 s cachuje po IP.
 *    Zablokovaný prohlížeč dostane HTML stránku (obsah v `site_settings.sandbox_ip_block_page`), ostatní JSON.
 *    Lokální testy: přímý loopback bez hlaviček proxy a hlavička `x-pupen-test-bypass` (= CRON_SECRET)
 *    whitelist obcházejí; `x-force-ip-check: 1` obejití vypne. Časování (`starts_at`, `ends_at`, expirace IP)
 *    vyhodnocuje DB funkce `check_sandbox_ip` (migrace 008).
 * 2. Jazykové přesměrování podle cookie NEXT_LOCALE (výchozí `cs`).
 * `/api`, `/auth`, `/_next` a statické soubory jazykové přesměrování nemění.
 */

type Locale = 'cs' | 'en';
const LOCALE_COOKIE = 'NEXT_LOCALE';
const COOKIE_OPTS = { path: '/', sameSite: 'lax' as const, maxAge: 60 * 60 * 24 * 365 };

function isLocale(value: string | null | undefined): value is Locale {
  return value === 'cs' || value === 'en';
}

// ---------------------------------------------------------------------------
// IP whitelist sandboxu
// ---------------------------------------------------------------------------
const IP_CACHE_TTL_MS = 30_000;
const IP_CACHE_MAX = 500;
const ipCache = new Map<string, { allowed: boolean; at: number }>();

function isTruthyEnv(value: string | undefined) {
  return value === '1' || value === 'true';
}

function isSandboxDeployment(req: NextRequest): boolean {
  if (isTruthyEnv(process.env.PUPEN_SANDBOX) || isTruthyEnv(process.env.NEXT_PUBLIC_IS_SANDBOX)) return true;
  return req.nextUrl.hostname.includes('sandbox');
}

async function isIpAllowed(ip: string | null): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // Bez DB nelze whitelist ověřit. Fail-open: sandbox bez databáze stejně nefunguje.
  if (!url || !key) return true;

  const cacheKey = ip || 'unknown';
  const hit = ipCache.get(cacheKey);
  if (hit && Date.now() - hit.at < IP_CACHE_TTL_MS) return hit.allowed;

  try {
    const res = await fetch(`${url}/rest/v1/rpc/check_sandbox_ip`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_ip: ip || '' }),
      signal: AbortSignal.timeout(2000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const allowed = (await res.json()) === true;
    if (ipCache.size >= IP_CACHE_MAX) ipCache.clear();
    ipCache.set(cacheKey, { allowed, at: Date.now() });
    return allowed;
  } catch (error) {
    console.error('[proxy] Ověření IP whitelistu selhalo, požadavek se propouští:', error instanceof Error ? error.message : error);
    return true;
  }
}

let blockPageCache: { settings: BlockPageSettings; at: number } | null = null;

/** Obsah stránky blokace. Při výpadku DB nebo chybějícím řádku se použije výchozí základní hláška. */
async function loadBlockPage(): Promise<BlockPageSettings> {
  if (blockPageCache && Date.now() - blockPageCache.at < IP_CACHE_TTL_MS) return blockPageCache.settings;
  try {
    const settings = await loadBlockPageConfig();
    blockPageCache = { settings, at: Date.now() };
    return settings;
  } catch (error) {
    console.error('[proxy] Načtení stránky blokace selhalo, použije se výchozí:', error instanceof Error ? error.message : error);
    return DEFAULT_BLOCK_PAGE;
  }
}

/** Jediná výjimka z whitelistu: odeslání žádosti o přidání IP, pokud je v adminu povolená. */
async function isAllowedIpRequest(req: NextRequest) {
  return req.method === 'POST' && req.nextUrl.pathname === '/api/public/ip-request' && (await loadBlockPage()).allow_ip_request;
}

async function ipBlockedResponse(req: NextRequest, ip: string | null) {
  const headers = { 'Cache-Control': 'no-store', Vary: 'Accept' };
  const { pathname } = req.nextUrl;
  const wantsHtml = (req.headers.get('accept') || '').includes('text/html');
  if (pathname === '/api' || pathname.startsWith('/api/') || !wantsHtml) {
    return NextResponse.json({ error: 'ip_not_allowed', message: cs.sandbox.ipBlocked }, { status: 403, headers });
  }
  const html = renderBlockPage({
    settings: await loadBlockPage(),
    lang: pathname.split('/')[1] === 'en' ? 'en' : 'cs',
    // Hlavičku s IP může podvrhnout klient, zobrazíme jen hodnotu ve tvaru adresy.
    clientIp: ip && !ip.includes('/') && isValidIpOrCidr(ip) ? ip : null,
  });
  return new NextResponse(html, { status: 403, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
}

const API_GLOBAL_LIMIT = 600;
const API_LIMIT_EXEMPT = /^\/api\/(admin|cron|health|wallet\/apple|voting|public\/voting|board\/qa|board\/quiz)(\/|$)/;

// ---------------------------------------------------------------------------
// Režim údržby (ADM-017)
// ---------------------------------------------------------------------------
let maintenanceCache: { value: MaintenanceSettings; at: number } | null = null;

/** Veřejný klíč `site.maintenance` přes anon klíč (cache 15 s). Chyba DB = web běží normálně. */
async function loadMaintenance(): Promise<MaintenanceSettings> {
  if (maintenanceCache && Date.now() - maintenanceCache.at < 15_000) return maintenanceCache.value;
  const off = parseMaintenance(null);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return off;
  try {
    const res = await fetch(`${url}/rest/v1/site_settings?select=value&key=eq.${SITE_KEYS.maintenance}&is_public=eq.true`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(2000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as { value: unknown }[];
    const value = parseMaintenance(rows[0]?.value);
    maintenanceCache = { value, at: Date.now() };
    return value;
  } catch (error) {
    console.error('[proxy] Načtení režimu údržby selhalo:', error instanceof Error ? error.message : error);
    return off;
  }
}

let readonlyCache: { value: boolean; at: number } | null = null;

/** Nouzový režim jen pro čtení (SEC-040): veřejný klíč `site.readonly`, cache 10 s, chyba DB = zápisy povolené. */
async function isReadonlyMode(): Promise<boolean> {
  if (readonlyCache && Date.now() - readonlyCache.at < 10_000) return readonlyCache.value;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return false;
  try {
    const res = await fetch(`${url}/rest/v1/site_settings?select=value&key=eq.${SITE_KEYS.readonly}&is_public=eq.true`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(2000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as { value: unknown }[];
    const value = parseReadonly(rows[0]?.value).enabled;
    readonlyCache = { value, at: Date.now() };
    return value;
  } catch (error) {
    console.error('[proxy] Načtení režimu jen pro čtení selhalo:', error instanceof Error ? error.message : error);
    return false;
  }
}

const staffCache = new Map<string, { staff: boolean; at: number }>();

/**
 * Přihlášený správce (admin, moderátor, superadmin) projde režimem údržby i na veřejný web. Token se ověřuje u Supabase
 * Auth, role se čte přes RLS vlastního profilu; výsledek se 60 s drží v paměti (podle otisku tokenu).
 */
async function isStaffRequest(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get('pupen-at')?.value;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !key || token.length > 4000) return false;
  const cached = staffCache.get(token);
  if (cached && Date.now() - cached.at < 60_000) return cached.staff;
  try {
    const headers = { apikey: key, Authorization: `Bearer ${token}` };
    const userRes = await fetch(`${url}/auth/v1/user`, { headers, signal: AbortSignal.timeout(2000), cache: 'no-store' });
    if (!userRes.ok) throw new Error('auth');
    const user = (await userRes.json()) as { id?: string };
    if (!user.id || !/^[0-9a-f-]{36}$/i.test(user.id)) throw new Error('user');
    const profRes = await fetch(`${url}/rest/v1/profiles?select=role,is_active&id=eq.${user.id}`, { headers, signal: AbortSignal.timeout(2000), cache: 'no-store' });
    const rows = profRes.ok ? ((await profRes.json()) as { role: string; is_active: boolean }[]) : [];
    const staff = rows[0]?.is_active === true && ['moderator', 'admin', 'superadmin'].includes(rows[0].role);
    if (staffCache.size > 200) staffCache.clear();
    staffCache.set(token, { staff, at: Date.now() });
    return staff;
  } catch {
    return false;
  }
}

async function maintenanceResponse(req: NextRequest, settings: MaintenanceSettings) {
  const { pathname } = req.nextUrl;
  const headers = { 'Cache-Control': 'no-store', 'Retry-After': '600' };
  const wantsHtml = (req.headers.get('accept') || '').includes('text/html');
  if (pathname.startsWith('/api/') || !wantsHtml) {
    return NextResponse.json({ error: 'maintenance' }, { status: 503, headers });
  }
  return new NextResponse(renderMaintenancePage(settings, pathname.split('/')[1] === 'en' ? 'en' : 'cs'), {
    status: 503,
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

// ---------------------------------------------------------------------------
// Obejití whitelistu pro lokální testy (Playwright / curl z Claude Code)
// ---------------------------------------------------------------------------
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const FORWARDING_HEADERS = ['x-forwarded-for', 'cf-connecting-ip', 'x-real-ip', 'true-client-ip', 'forwarded', 'x-forwarded-host'];

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Přímý lokální požadavek: hostitel je loopback a nepřišel přes proxy (žádná hlavička s IP klienta).
 * Požadavek s podvrženou externí IP (X-Forwarded-For: 1.2.3.4) se kontroluje normálně.
 */
function isDirectLoopback(req: NextRequest): boolean {
  if (!LOOPBACK_HOSTS.has(req.nextUrl.hostname)) return false;
  return FORWARDING_HEADERS.every((name) => !req.headers.get(name));
}

/** Interní testovací obejití: hlavička `x-pupen-test-bypass` se musí rovnat CRON_SECRET (min. 16 znaků). */
function hasTestBypass(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get('x-pupen-test-bypass');
  return !!secret && secret.length >= 16 && !!given && safeEqual(given, secret);
}

/** `x-force-ip-check: 1` vypne obě obejití, aby šla otestovat blokace 403. */
function skipsWhitelist(req: NextRequest): boolean {
  if (req.headers.get('x-force-ip-check') === '1') return false;
  return isDirectLoopback(req) || hasTestBypass(req);
}

// ---------------------------------------------------------------------------

/** Mutační API bez ochrany Originem: webhooky třetích stran, Apple Wallet a veřejné API s klíčem (bez cookie relace). */
const CSRF_EXEMPT = /^\/api\/(payments\/webhook|wallet\/apple|v1|cron|health)(\/|$)/;

/**
 * CSRF (SEC): prohlížeč u zápisu na jiný původ pošle Origin. Pokud Origin není stejný jako Host (nebo veřejná adresa webu),
 * zápis se odmítne. Požadavky bez Origin (server-server, curl, testy) projdou, ty cookie relaci stejně nepřijímají.
 */
function csrfBlocked(req: NextRequest): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || CSRF_EXEMPT.test(req.nextUrl.pathname)) return false;
  const origin = req.headers.get('origin');
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).host.toLowerCase();
  } catch {
    return true;
  }
  const allowed = new Set<string>();
  for (const h of [req.headers.get('x-forwarded-host'), req.headers.get('host')]) if (h) allowed.add(h.split(',')[0].trim().toLowerCase());
  try {
    if (process.env.NEXT_PUBLIC_SITE_URL) allowed.add(new URL(process.env.NEXT_PUBLIC_SITE_URL).host.toLowerCase());
  } catch {
    /* neplatná adresa se ignoruje */
  }
  return !allowed.has(host);
}

async function handleProxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Citlivé cesty (skryté soubory, repozitář, interní dokumentace) vrací vždy 404, bez přesměrování na locale.
  if (/^\/(\.(git|env|svn|ht)|docs(\/|$)|node_modules(\/|$)|supabase(\/|$))/i.test(pathname)) return new NextResponse('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

  // Samostatná stavová stránka na subdoméně status.*: bez locale přesměrování a bez hlavní navigace.
  const requestHost = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').split(',')[0].trim().split(':')[0].toLowerCase();
  if (requestHost.startsWith('status.') && !pathname.startsWith('/api/') && !pathname.startsWith('/_next') && !/\.[^/]+$/.test(pathname)) {
    const url = req.nextUrl.clone();
    url.pathname = '/status-site';
    return NextResponse.rewrite(url);
  }

  if (pathname !== '/api/health' && !pathname.startsWith('/api/wallet/apple/') && isSandboxDeployment(req) && !skipsWhitelist(req)) {
    const ip = getClientIp(req.headers);
    if (!(await isIpAllowed(ip)) && !(await isAllowedIpRequest(req))) return ipBlockedResponse(req, ip);
  }

  // Globální pojistka proti zahlcení (SEC-016): na IP max. API_GLOBAL_LIMIT požadavků za minutu. Hlasovací kabina
  // (polling členů sedících za jednou IP na schůzi), živé Q&A a kvíz (celý sál za jednou IP, mají vlastní limit), cron, health a administrace se nepočítají; jednotlivé
  // veřejné endpointy mají navíc vlastní přísnější limity.
  if (pathname.startsWith('/api/') && csrfBlocked(req)) {
    return NextResponse.json({ error: 'csrf_origin' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }

  if (pathname.startsWith('/api/') && !API_LIMIT_EXEMPT.test(pathname) && !skipsWhitelist(req)) {
    const rl = rateLimit(`api:${getClientIp(req.headers) ?? 'unknown'}`, API_GLOBAL_LIMIT, 60_000);
    if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec), 'Cache-Control': 'no-store' } });
  }

  if (pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !readonlyExempt(pathname) && !skipsWhitelist(req) && (await isReadonlyMode())) {
    return NextResponse.json({ error: 'readonly_mode' }, { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '600' } });
  }

  if (!maintenanceExempt(pathname) && !skipsWhitelist(req)) {
    const maintenance = await loadMaintenance();
    if (maintenance.enabled && !(await isStaffRequest(req))) return maintenanceResponse(req, maintenance);
  }

  // Korelační ID požadavku (SEC-047): jde do handleru i do odpovědi, v logu spojí chybu s požadavkem.
  if (pathname.startsWith('/api/')) {
    const given = req.headers.get('x-request-id') ?? '';
    const id = /^[\w-]{8,64}$/.test(given) ? given : crypto.randomUUID();
    const headers = new Headers(req.headers);
    headers.set('x-request-id', id);
    const res = NextResponse.next({ request: { headers } });
    res.headers.set('x-request-id', id);
    return res;
  }

  const isPublicFile = /\.[^/]+$/.test(pathname);
  if (
    pathname.startsWith('/api') ||
    pathname.startsWith('/go/') ||
    pathname.startsWith('/embed/') ||
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/.well-known') ||
    isPublicFile
  ) {
    return NextResponse.next();
  }

  const segment = pathname.split('/')[1];
  if (!isLocale(segment)) {
    const cookieLocale = req.cookies.get(LOCALE_COOKIE)?.value;
    const locale: Locale = isLocale(cookieLocale) ? cookieLocale : 'cs';
    const url = req.nextUrl.clone();
    url.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;
    const response = NextResponse.redirect(url);
    response.cookies.set(LOCALE_COOKIE, locale, COOKIE_OPTS);
    return response;
  }

  const response = NextResponse.next();
  if (req.cookies.get(LOCALE_COOKIE)?.value !== segment) {
    response.cookies.set(LOCALE_COOKIE, segment, COOKIE_OPTS);
  }
  return response;
}

/** Sandbox nesmí do vyhledávačů: každá odpověď dostane X-Robots-Tag (na ostré doméně se nepřidává). */
export async function proxy(req: NextRequest) {
  const res = await handleProxy(req);
  if (isSandboxDeployment(req) && res instanceof Response) res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return res;
}

export default proxy;

export const config = {
  // Běží i pro /api a statické soubory kvůli IP whitelistu sandboxu; jazyková logika je výše přeskočí.
  matcher: ['/((?!_next/static/|_next/image|favicon\\.ico|wallet-logo\\.png|logo\\.png|img/social/).*)'],
};
