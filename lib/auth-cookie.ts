/**
 * Cookie s access tokenem Supabase. Plnou session (včetně refresh tokenu) drží supabase-js v localStorage;
 * do cookie se zrcadlí jen krátkodobý access token, aby serverové stránky (např. /admin) poznaly uživatele.
 * Cookie je technicky nezbytná (přihlášení), SameSite=Lax a platí jen do vypršení tokenu.
 */
export const ACCESS_TOKEN_COOKIE = 'pupen-at';

type SessionLike = { access_token: string; expires_at?: number | null } | null | undefined;

/** Jen v prohlížeči: zapíše nebo smaže cookie podle aktuální session. */
export function writeAccessTokenCookie(session: SessionLike) {
  if (typeof document === 'undefined') return;
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  if (!session?.access_token) {
    document.cookie = `${ACCESS_TOKEN_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
    return;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const maxAge = session.expires_at ? Math.max(0, session.expires_at - nowSec) : 3600;
  document.cookie = `${ACCESS_TOKEN_COOKIE}=${encodeURIComponent(session.access_token)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}
