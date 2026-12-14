import { NextResponse, type NextRequest } from 'next/server';

/**
 * Next 16 proxy (middleware) Design Shellu: jen jazykové přesměrování.
 * Cesty bez locale (`/`, `/neco`) přesměruje na `/cs/...` nebo `/en/...` podle cookie NEXT_LOCALE
 * (výchozí `cs`) a cookie udržuje v souladu s aktuálním jazykem. `/api`, `/_next` a statické soubory
 * proxy nemění. Bezpečnostní vrstvy (bany, public mode, read-only) se vrátí až s vlastním modulem.
 */

type Locale = 'cs' | 'en';
const LOCALE_COOKIE = 'NEXT_LOCALE';
const COOKIE_OPTS = { path: '/', sameSite: 'lax' as const, maxAge: 60 * 60 * 24 * 365 };

function isLocale(value: string | null | undefined): value is Locale {
  return value === 'cs' || value === 'en';
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const isPublicFile = /\.[^/]+$/.test(pathname);
  if (pathname.startsWith('/api') || pathname.startsWith('/_next') || pathname.startsWith('/.well-known') || isPublicFile) {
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
  matcher: ['/((?!_next/|api/|favicon\\.ico|manifest\\.json|sw\\.js|.*\\.(?:css|js|png|jpg|jpeg|webp|svg|ico|woff|woff2|xml|txt)$).*)'],
};
