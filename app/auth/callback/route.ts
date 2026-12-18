import { safeNextPath } from '@/lib/safe-redirect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL_OTP_TYPES = new Set(['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email']);

function localeFrom(path: string, cookieHeader: string | null): 'cs' | 'en' {
  const seg = path.split('/')[1];
  if (seg === 'cs' || seg === 'en') return seg;
  const match = (cookieHeader || '').match(/(?:^|;\s*)NEXT_LOCALE=(cs|en)/);
  return (match?.[1] as 'cs' | 'en') || 'cs';
}

function redirect(location: string) {
  // Relativní Location: funguje stejně za reverzní proxy i na localhostu (žádná závislost na origin).
  return new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

/**
 * Návrat z e-mailových odkazů a OAuth (potvrzení registrace, Magic Link, obnova hesla, Google).
 *
 * Supabase sem posílá `?code=` (PKCE) nebo `?token_hash=&type=` a náš parametr `next`.
 * PKCE kód lze vyměnit jen v prohlížeči, který o odkaz požádal (code verifier je v jeho úložišti),
 * proto route ověří a očistí cíl (jen relativní cesta na tomto webu) a předá kód cílové stránce.
 * Výměnu provede supabase-js při načtení stránky, `token_hash` ověří AuthProvider.
 * Chyba nebo chybějící kód vede na přihlášení s hláškou.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const params = url.searchParams;
  const rawNext = params.get('next');
  const lang = localeFrom(rawNext || '', req.headers.get('cookie'));
  const next = safeNextPath(rawNext, `/${lang}`);

  const code = params.get('code');
  const tokenHash = params.get('token_hash');
  const type = params.get('type');
  const hasError = params.has('error') || params.has('error_code');
  const validToken = !!tokenHash && !!type && EMAIL_OTP_TYPES.has(type);

  if (hasError) {
    // OAuth: GoTrue nepropojenému Google účtu nový účet nezaloží (trigger block_oauth_signup).
    const detail = `${params.get('error_description') ?? ''} ${params.get('error_code') ?? ''}`;
    const unlinked = /google_not_linked|database error saving new user|unexpected_failure/i.test(detail);
    return redirect(`/${lang}/prihlaseni?error=${unlinked ? 'google_not_linked' : 'callback'}`);
  }
  if (!code && !validToken) {
    return redirect(`/${lang}/prihlaseni?error=callback`);
  }

  const dest = new URL(next, 'http://pupen.invalid');
  if (code) dest.searchParams.set('code', code);
  if (validToken) {
    dest.searchParams.set('token_hash', tokenHash!);
    dest.searchParams.set('type', type!);
  }
  return redirect(`${dest.pathname}${dest.search}${dest.hash}`);
}
