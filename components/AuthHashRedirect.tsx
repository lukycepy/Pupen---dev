'use client';

import { useEffect } from 'react';

/**
 * Záchranná síť pro odkazy obnovy hesla / pozvánky ze Supabase.
 *
 * Když `redirect_to` z e-mailového odkazu není v povolených Redirect URLs GoTrue (nebo jde o starý e-mail
 * s interní URL `https://localhost:3001/...`), Supabase přesměruje na Site URL – úvodní stránku – a tokeny
 * nechá v hash fragmentu (`#access_token=…&type=recovery`). Úvodní stránka formulář pro nové heslo nemá,
 * takže uživatele (včetně hash fragmentu) přepošleme na `/[lang]/reset-password`.
 *
 * Záměrně jen na úvodní stránce: recovery odkazy pro impersonaci míří na /admin/dashboard a /clen,
 * kde si session z hashe zpracuje klient Supabase sám.
 */
export function AuthHashRedirect({ lang }: { lang: string }) {
  useEffect(() => {
    try {
      const { pathname, hash } = window.location;
      if (!hash || hash.length < 2) return;
      const params = new URLSearchParams(hash.slice(1));
      const type = params.get('type') || '';
      const isAuthHash = !!(params.get('access_token') || params.get('error_code'));
      if (!isAuthHash) return;
      if (!['recovery', 'invite', ''].includes(type)) return;
      if (!params.get('access_token') && !/otp_expired|access_denied/i.test(params.get('error_code') || params.get('error') || '')) return;
      const safeLang = lang === 'en' ? 'en' : 'cs';
      const isHome = pathname === '/' || pathname === `/${safeLang}` || pathname === `/${safeLang}/`;
      if (!isHome) return;
      window.location.replace(`/${safeLang}/reset-password${hash}`);
    } catch {}
  }, [lang]);
  return null;
}
