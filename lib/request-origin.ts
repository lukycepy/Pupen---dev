import { getPublicBaseUrl } from '@/lib/public-base-url';

function firstHeaderValue(value: string | null) {
  return String(value || '')
    .split(',')
    .map((part) => part.trim())
    .find(Boolean) || null;
}

function originFromUrlLike(value: string | null) {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function getRequestOrigin(req: Request) {
  const origin = originFromUrlLike(req.headers.get('origin'));
  if (origin) return origin;
  return originFromUrlLike(req.headers.get('referer'));
}

function forwardedOrigin(req: Request) {
  const proto = firstHeaderValue(req.headers.get('x-forwarded-proto'));
  const host = firstHeaderValue(req.headers.get('x-forwarded-host')) || firstHeaderValue(req.headers.get('host'));
  if (!host) return null;
  return originFromUrlLike(`${proto || 'https'}://${host}`);
}

function allowedOrigins(req: Request) {
  const out = new Set<string>();

  try {
    out.add(new URL(req.url).origin);
  } catch {}

  const publicOrigin = originFromUrlLike(getPublicBaseUrl());
  if (publicOrigin) out.add(publicOrigin);

  const forwarded = forwardedOrigin(req);
  if (forwarded) out.add(forwarded);

  return out;
}

export function isSameSiteRequest(req: Request) {
  const origin = getRequestOrigin(req);
  const secFetchSite = String(req.headers.get('sec-fetch-site') || '').toLowerCase();
  if (!origin) {
    if (secFetchSite === 'same-origin' || secFetchSite === 'same-site' || secFetchSite === 'none') return true;
    return process.env.NODE_ENV !== 'production';
  }

  try {
    if (allowedOrigins(req).has(origin)) return true;

    if (process.env.NODE_ENV !== 'production') {
      const host = new URL(origin).hostname;
      if (host === 'localhost' || host === '127.0.0.1') return true;
    }
  } catch {}

  return false;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1']);

function extraAllowedAuthHosts() {
  return String(process.env.AUTH_REDIRECT_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Veřejná základní URL pro odkazy v e-mailech (`redirect_to` u recovery/invite odkazů Supabase).
 *
 * Za reverzní proxy (Caddy/Nginx → `next start` na :3000/:3001) je `req.url` interní
 * (`https://localhost:3001/...`). Skládat z něj `redirect_to` je chyba: Supabase takovou URL nemá
 * v povolených Redirect URLs, a proto uživatele po kliknutí přesměruje na Site URL (úvodní stránku)
 * místo `/[lang]/reset-password`. Proto:
 * - forwarded host (`x-forwarded-host` / `host`) použijeme jen tehdy, je-li to veřejný host aplikace
 *   (NEXT_PUBLIC_SITE_URL) nebo je výslovně povolený v `AUTH_REDIRECT_HOSTS` (čárkami oddělené),
 * - localhost jen mimo produkci (lokální vývoj),
 * - jinak vždy `getPublicBaseUrl()`.
 */
export function getPublicAuthBaseUrl(req?: Request | null) {
  const publicBase = getPublicBaseUrl();
  if (!req) return publicBase;
  let publicHost = '';
  try {
    publicHost = new URL(publicBase).host.toLowerCase();
  } catch {}

  const forwarded = forwardedOrigin(req);
  if (forwarded) {
    try {
      const u = new URL(forwarded);
      const host = u.host.toLowerCase();
      if (u.protocol === 'https:' && (host === publicHost || extraAllowedAuthHosts().includes(host))) return u.origin;
    } catch {}
  }

  if (process.env.NODE_ENV !== 'production') {
    try {
      const u = new URL(req.url);
      if (LOCAL_HOSTS.has(u.hostname)) return u.origin;
    } catch {}
  }
  return publicBase;
}
