import { NextResponse, type NextRequest } from 'next/server';
import { getClientIp } from '@/lib/client-ip';
import { readOnlyGuardResponse } from '@/lib/security/read-only';

type CacheEntry = { banned: boolean; atMs: number };
type Locale = 'cs' | 'en';
type PublicModeCacheEntry = { mode: 'default' | 'maintenance' | 'onepage'; active: boolean; atMs: number };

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
    config?: { public_mode?: unknown; mode_active?: unknown };
  };
  const mode: PublicModeCacheEntry['mode'] =
    json?.config?.public_mode === 'maintenance' || json?.config?.public_mode === 'onepage'
      ? json.config.public_mode
      : 'default';
  const active = json?.config?.mode_active === true && mode !== 'default';
  const entry = { mode, active, atMs: now };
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

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname === '/Autodiscover/Autodiscover.xml') {
    const url = req.nextUrl.clone();
    url.pathname = '/autodiscover/autodiscover.xml';
    return NextResponse.rewrite(url);
  }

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
  matcher: ['/Autodiscover/Autodiscover.xml', '/((?!_next/|.*\\..*).*)'],
};
