import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_BLOCK_PAGE, renderBlockPage, type BlockPageSettings } from '@/lib/block-page';
import { loadBlockPageConfig } from '@/lib/block-page-server';
import { getClientIp, isValidIpOrCidr } from '@/lib/client-ip';
import cs from '@/dictionaries/cs.json';

/**
 * Next 16 proxy (middleware):
 * 1. IP whitelist sandboxu (CUST-003): jen na sandbox nasazení a jen když je whitelist zapnutý v adminu
 *    (`site_settings.sandbox.ip_whitelist`). Seznam adres se nečte přímo: proxy volá DB funkci
 *    `check_sandbox_ip`, která vrací jen ano/ne. Výsledek se na 30 s cachuje po IP.
 *    Zablokovaný prohlížeč dostane HTML stránku (obsah v `site_settings.sandbox_ip_block_page`), ostatní JSON.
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

// ---------------------------------------------------------------------------

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname !== '/api/health' && isSandboxDeployment(req)) {
    const ip = getClientIp(req.headers);
    if (!(await isIpAllowed(ip)) && !(await isAllowedIpRequest(req))) return ipBlockedResponse(req, ip);
  }

  const isPublicFile = /\.[^/]+$/.test(pathname);
  if (
    pathname.startsWith('/api') ||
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

export default proxy;

export const config = {
  // Běží i pro /api a statické soubory kvůli IP whitelistu sandboxu; jazyková logika je výše přeskočí.
  matcher: ['/((?!_next/static/|_next/image|favicon\\.ico).*)'],
};
