import { NextResponse, type NextRequest } from 'next/server';
import { getClientIp } from '@/lib/client-ip';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { isSandboxEnv } from '@/lib/env/sandbox';
import {
  envWhitelistEnabled,
  envWhitelistIps,
  evaluateIpWhitelistWindow,
  getAccessClientIp,
  ipBlockedHtml,
  ipMatchesList,
  isDirectLocalRequest,
  isLoopbackIp,
  isWhitelistExemptPath,
  normalizeIpSchedule,
  parseIpList,
  type IpSchedule,
} from '@/lib/security/ip-whitelist';

type CacheEntry = { banned: boolean; atMs: number };
type Locale = 'cs' | 'en';
type PublicModeCacheEntry = {
  mode: 'default' | 'maintenance' | 'onepage';
  active: boolean;
  atMs: number;
  texts?: { title_cs?: string | null; body_cs?: string | null; title_en?: string | null; body_en?: string | null };
};
type IpWhitelistCacheEntry = { enabled: boolean; ips: string[]; schedule: IpSchedule; atMs: number };

const cache: Map<string, CacheEntry> = (globalThis as any).__PUPEN_EDGE_BAN_CACHE__ || new Map();
(globalThis as any).__PUPEN_EDGE_BAN_CACHE__ = cache;
const BAN_CACHE_TTL_MS = 30_000;
const BAN_CACHE_MAX_ENTRIES = 5000;
const BAN_CHECK_TIMEOUT_MS = 1500;

function setBanCache(key: string, entry: CacheEntry) {
  // Map drží pořadí vložení: smazání + vložení posune klíč na konec (nejnovější).
  cache.delete(key);
  cache.set(key, entry);
  if (cache.size <= BAN_CACHE_MAX_ENTRIES) return;
  for (const [k, v] of cache) {
    if (entry.atMs - v.atMs >= BAN_CACHE_TTL_MS) cache.delete(k);
    else break;
  }
  while (cache.size > BAN_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
const LOCALE_COOKIE = 'NEXT_LOCALE';

function getBearerToken(req: NextRequest) {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const m = String(auth).match(/^Bearer\s+(.+)$/i);
  if (m?.[1]) return m[1];
  return null;
}

function base64UrlDecode(s: string) {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  const b64 = (s + pad).replace(/-/g, '+').replace(/_/g, '/');
  return atob(b64);
}

function getJwtSub(token: string) {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const json = JSON.parse(base64UrlDecode(parts[1]));
    const sub = json?.sub ? String(json.sub) : '';
    return sub || null;
  } catch {
    return null;
  }
}

async function isBanned(ip: string | null, identityId: string | null) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) return false;

  const k = `${ip || 'noip'}:${identityId || 'noid'}`;
  const now = Date.now();
  const prev = cache.get(k);
  if (prev && now - prev.atMs < BAN_CACHE_TTL_MS) return prev.banned;

  const res = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/rpc/security_is_banned`, {
    method: 'POST',
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ip_text: ip, identity_id: identityId }),
    signal: AbortSignal.timeout(BAN_CHECK_TIMEOUT_MS),
  }).catch(() => null);

  // Fail-open: pomalá/nedostupná DB nesmí zablokovat celý web.
  if (!res || !res.ok) return false;
  const json: any = await res.json().catch(() => null);
  const banned =
    typeof json === 'boolean'
      ? json
      : Array.isArray(json) && typeof json[0] === 'boolean'
        ? json[0]
        : false;
  setBanCache(k, { banned, atMs: now });
  return banned;
}

const IP_WL_TTL_MS = 15_000;

/** Konfigurace whitelistu: env (SANDBOX_IP_WHITELIST_ENABLED / SANDBOX_ALLOWED_IPS) + DB `site_settings` (id=1). */
async function getIpWhitelistConfig(): Promise<IpWhitelistCacheEntry> {
  const now = Date.now();
  const g = globalThis as any;
  const cached = g.__PUPEN_IP_WL_CACHE__ as IpWhitelistCacheEntry | null | undefined;
  if (cached && now - cached.atMs < IP_WL_TTL_MS) return cached;

  const envForced = envWhitelistEnabled();
  let enabled = envForced;
  let schedule: IpSchedule = { mode: 'always' };
  const ips = new Set(envWhitelistIps());
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (url && key) {
    const res = await fetch(
      `${url.replace(/\/+$/, '')}/rest/v1/site_settings?id=eq.1&select=*`,
      { headers: { apikey: key, authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(BAN_CHECK_TIMEOUT_MS) },
    ).catch(() => null);
    const rows: any = res?.ok ? await res.json().catch(() => null) : null;
    const row = Array.isArray(rows) ? rows[0] : null;
    if (row) {
      if (row.sandbox_ip_whitelist_enabled === true) enabled = true;
      for (const ip of parseIpList(row.sandbox_allowed_ips)) ips.add(ip);
      // Vynucení přes env platí trvale; rozvrh z DB se vztahuje jen na zapnutí z administrace.
      if (!envForced) schedule = normalizeIpSchedule(row.sandbox_ip_schedule);
    }
  }
  // Pojistka proti zamčení: prázdný seznam = whitelist se neuplatní.
  const entry = { enabled: enabled && ips.size > 0, ips: [...ips], schedule, atMs: now };
  g.__PUPEN_IP_WL_CACHE__ = entry;
  return entry;
}

async function ipWhitelistResponse(req: NextRequest): Promise<NextResponse | null> {
  const { pathname } = req.nextUrl;
  if (isWhitelistExemptPath(pathname)) return null;
  // Zablokovaná IP musí mít možnost podat žádost o povolení (jen tento endpoint, jen POST).
  if (pathname === '/api/security/ip-whitelist-request' && req.method === 'POST') return null;
  if (!isSandboxEnv(req.nextUrl.hostname)) return null;
  if (isDirectLocalRequest(req.headers)) return null;
  const ip = getAccessClientIp(req.headers);
  if (isLoopbackIp(ip)) return null;
  const cfg = await getIpWhitelistConfig();
  if (!cfg.enabled || ipMatchesList(ip, cfg.ips)) return null;
  // Okno se vyhodnocuje při každém požadavku (cache drží jen konfiguraci).
  const now = new Date();
  const win = evaluateIpWhitelistWindow(cfg.schedule, now);
  if (!win.active) return null;
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (win.remainingMs !== null) headers['Retry-After'] = String(Math.ceil(win.remainingMs / 1000));
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'IP_NOT_ALLOWED', endsAt: win.endsAt?.toISOString() || null }, { status: 403, headers });
  }
  const lang = pathname === '/en' || pathname.startsWith('/en/') ? 'en' : pathname.startsWith('/cs') ? 'cs' : getPreferredLocale(req);
  return new NextResponse(ipBlockedHtml(lang, ip, win.endsAt, now), {
    status: 403,
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex' },
  });
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** Čistá stránka údržby s HTTP 503 (admin, člen, přihlášení a /api/health zůstávají dostupné). */
function maintenanceResponse(locale: Locale, texts: PublicModeCacheEntry['texts']) {
  const en = locale === 'en';
  const strip = (v: string | null | undefined) => String(v || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const title = strip(en ? texts?.title_en : texts?.title_cs) || (en ? 'Planned maintenance' : 'Probíhá údržba webu');
  const body =
    strip(en ? texts?.body_en : texts?.body_cs) ||
    (en ? 'We are improving the website. Please try again later.' : 'Web je dočasně nedostupný kvůli údržbě. Zkuste to prosím později.');
  const html = `<!DOCTYPE html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} · Pupen</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fafaf9;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1c1917}
.c{max-width:520px;margin:24px;background:#fff;border:2px solid #000;border-radius:28px;padding:40px;text-align:center;box-shadow:8px 8px 0 #16a34a}
.b{font-weight:900;font-size:22px;color:#16a34a;margin-bottom:18px}h1{font-size:26px;margin:0 0 12px;font-weight:900}p{margin:0 0 18px;line-height:1.6;color:#44403c;font-weight:600}
a{color:#16a34a;font-weight:800}</style></head><body><main class="c"><div class="b">Pupen</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(body)}</p>
<a href="/${en ? 'cs' : 'en'}/odstavka">${en ? 'Česky' : 'English'}</a></main></body></html>`;
  return new NextResponse(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '1800' },
  });
}

function isLocale(value: string | null | undefined): value is Locale {
  return value === 'cs' || value === 'en';
}

function getPreferredLocale(req: NextRequest): Locale {
  const cookieLocale = req.cookies.get(LOCALE_COOKIE)?.value;
  if (isLocale(cookieLocale)) return cookieLocale;
  return 'cs';
}

function setPublicModeCache(entry: PublicModeCacheEntry) {
  (globalThis as any).__PUPEN_PUBLIC_MODE_CACHE__ = entry;
}

// Behind Nginx/Cloudflare the public origin may not be reachable from the server itself,
// so try the local app port first and fall back to the request origin.
async function fetchSiteConfig(req: NextRequest) {
  const internalUrl = `http://127.0.0.1:${process.env.PORT || 3000}/api/site-config`;
  const originUrl = `${req.nextUrl.origin}/api/site-config`;
  const urls = internalUrl === originUrl ? [internalUrl] : [internalUrl, originUrl];
  for (const url of urls) {
    const res = await fetch(url, {
      headers: { 'x-proxy-site-mode': '1' },
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    }).catch(() => null);
    if (res?.ok) return res;
  }
  return null;
}

async function getPublicMode(req: NextRequest) {
  const now = Date.now();
  const cached = (globalThis as any).__PUPEN_PUBLIC_MODE_CACHE__ as PublicModeCacheEntry | null;
  if (cached && now - cached.atMs < 15_000) return cached;

  const res = await fetchSiteConfig(req);
  if (!res?.ok) {
    const fallback = { mode: 'default' as const, active: false, atMs: now };
    setPublicModeCache(fallback);
    return fallback;
  }

  const json = (await res.json().catch(() => ({}))) as {
    config?: {
      public_mode?: unknown;
      mode_active?: unknown;
      maintenance_title_cs?: string | null;
      maintenance_body_cs?: string | null;
      maintenance_title_en?: string | null;
      maintenance_body_en?: string | null;
    };
  };
  const mode: PublicModeCacheEntry['mode'] =
    json?.config?.public_mode === 'maintenance' || json?.config?.public_mode === 'onepage'
      ? json.config.public_mode
      : 'default';
  const active = json?.config?.mode_active === true && mode !== 'default';
  const c = json?.config;
  const entry: PublicModeCacheEntry = {
    mode,
    active,
    atMs: now,
    texts: { title_cs: c?.maintenance_title_cs, body_cs: c?.maintenance_body_cs, title_en: c?.maintenance_title_en, body_en: c?.maintenance_body_en },
  };
  setPublicModeCache(entry);
  return entry;
}

function isPublicModeExemptPath(pathname: string, locale: Locale, mode: PublicModeCacheEntry['mode']) {
  const prefix = `/${locale}`;
  const suffix = pathname.slice(prefix.length) || '/';
  const onepageExempt =
    mode === 'onepage' &&
    (suffix === '/prihlaska' ||
      suffix.startsWith('/prihlaska/') ||
      suffix === '/kontakt' ||
      suffix.startsWith('/kontakt/'));
  return (
    onepageExempt ||
    suffix === '/odstavka' ||
    suffix.startsWith('/odstavka/') ||
    suffix === '/info' ||
    suffix.startsWith('/info/') ||
    suffix === '/login' ||
    suffix.startsWith('/login/') ||
    suffix === '/forgot' ||
    suffix.startsWith('/forgot/') ||
    suffix === '/reset-password' ||
    suffix.startsWith('/reset-password/') ||
    suffix === '/admin' ||
    suffix.startsWith('/admin/') ||
    suffix === '/clen' ||
    suffix.startsWith('/clen/')
  );
}

function isAlwaysPublicModeExemptPath(pathname: string, locale: Locale) {
  const prefix = `/${locale}`;
  const suffix = pathname.slice(prefix.length) || '/';
  return (
    suffix === '/info' ||
    suffix.startsWith('/info/') ||
    suffix === '/odstavka' ||
    suffix.startsWith('/odstavka/') ||
    suffix === '/login' ||
    suffix.startsWith('/login/') ||
    suffix === '/forgot' ||
    suffix.startsWith('/forgot/') ||
    suffix === '/reset-password' ||
    suffix.startsWith('/reset-password/') ||
    suffix === '/admin' ||
    suffix.startsWith('/admin/') ||
    suffix === '/clen' ||
    suffix.startsWith('/clen/')
  );
}

const STATIC_PREFIXES = ['/_next/static/', '/_next/image', '/fonts/', '/images/', '/icons/'];
const STATIC_FILES = ['/favicon.ico', '/manifest.json', '/sw.js'];
const STATIC_EXT = /\.(css|js|png|jpg|jpeg|webp|svg|ico|woff|woff2)$/i;

/** Statické assety nikdy neprochází blokacemi. Koncovka sama neotevírá /api, /apps ani jazykové stránky. */
function isStaticAsset(pathname: string) {
  if (STATIC_FILES.includes(pathname) || STATIC_PREFIXES.some((p) => pathname.startsWith(p))) return true;
  return STATIC_EXT.test(pathname) && !/^\/(api|apps|cs|en)(\/|$)/.test(pathname);
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (isStaticAsset(pathname)) return NextResponse.next();

  if (pathname === '/Autodiscover/Autodiscover.xml') {
    const url = req.nextUrl.clone();
    url.pathname = '/autodiscover/autodiscover.xml';
    return NextResponse.rewrite(url);
  }

  // IP whitelist pro sandbox (výchozí stav vypnuto; loopback a /api/health vždy projdou).
  const ipBlocked = await ipWhitelistResponse(req);
  if (ipBlocked) return ipBlocked;

  const ip = getClientIp(req);
  const token = getBearerToken(req);
  const identityId = token ? getJwtSub(token) : null;
  if (ip || identityId) {
    if (await isBanned(ip, identityId)) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json({ error: 'Banned' }, { status: 403 });
      }
      return new NextResponse('Forbidden', { status: 403 });
    }
  }

  // Krizový Read-Only režim: centrálně blokuje mutace na /api/** (výjimky viz lib/security/read-only.ts).
  if (pathname.startsWith('/api/')) {
    const blocked = await readOnlyGuardResponse(req);
    if (blocked) return blocked;
  }

  // RFC 8058 one-click: poštovní klienti posílají POST na URL z hlavičky List-Unsubscribe (/unsubscribe?email=…).
  // /unsubscribe je stránka (GET = potvrzení v prohlížeči), POST proto přesměrujeme interně na API se stejnými parametry.
  if (pathname === '/unsubscribe' && req.method === 'POST') {
    const url = req.nextUrl.clone();
    url.pathname = '/api/newsletter/unsubscribe';
    return NextResponse.rewrite(url);
  }

  const isPublicFile = /\.[^/]+$/.test(pathname);
  if (
    pathname.startsWith('/api') ||
    pathname.startsWith('/apps') ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/offline') ||
    pathname.startsWith('/unsubscribe') ||
    pathname === '/link' ||
    pathname.startsWith('/link/') ||
    pathname.startsWith('/autodiscover') ||
    pathname.startsWith('/Autodiscover') ||
    pathname.startsWith('/.well-known') ||
    isPublicFile
  ) {
    return NextResponse.next();
  }

  const hasLocale = pathname === '/cs' || pathname.startsWith('/cs/') || pathname === '/en' || pathname.startsWith('/en/');
  if (!hasLocale) {
    const locale = getPreferredLocale(req);
    const url = req.nextUrl.clone();
    url.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;
    const response = NextResponse.redirect(url);
    response.cookies.set(LOCALE_COOKIE, locale, {
      path: '/',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 365,
    });
    return response;
  }

  const locale = pathname.startsWith('/en') ? 'en' : 'cs';
  if (isAlwaysPublicModeExemptPath(pathname, locale)) {
    const response = NextResponse.next();
    if (req.cookies.get(LOCALE_COOKIE)?.value !== locale) {
      response.cookies.set(LOCALE_COOKIE, locale, {
        path: '/',
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 365,
      });
    }
    return response;
  }
  const publicMode = await getPublicMode(req);
  if (publicMode.active && publicMode.mode === 'maintenance' && !isPublicModeExemptPath(pathname, locale, publicMode.mode)) {
    return maintenanceResponse(locale, publicMode.texts);
  }
  if (publicMode.active && !isPublicModeExemptPath(pathname, locale, publicMode.mode)) {
    const target = publicMode.mode === 'maintenance' ? `/${locale}/odstavka` : `/${locale}/info`;
    if (pathname !== target) {
      const url = req.nextUrl.clone();
      url.pathname = target;
      return NextResponse.redirect(url);
    }
  }
  const response = NextResponse.next();
  if (req.cookies.get(LOCALE_COOKIE)?.value !== locale) {
    response.cookies.set(LOCALE_COOKIE, locale, {
      path: '/',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return response;
}

export default proxy;

export const config = {
  matcher: [
    '/Autodiscover/Autodiscover.xml',
    '/((?!_next/|fonts/|images/|icons/|favicon\\.ico|manifest\\.json|sw\\.js|.*\\.(?:css|js|png|jpg|jpeg|webp|svg|ico|woff|woff2)$).*)',
    // API a jazykové stránky jdou přes proxy i s „koncovkou“ v URL, aby se tudy nedaly obejít blokace.
    '/api/:path*',
    '/apps/:path*',
    '/(cs|en)/:path*',
  ],
};
