'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, LogIn, LogOut } from 'lucide-react';
import { useAuth } from '@/app/context/AuthContext';
import type { Dictionary, Locale } from '@/lib/dictionary-types';
import { fmt, initials } from '@/lib/format';
import { isStaff } from '@/lib/rbac';

const iconButtonClass =
  'inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 rounded-xl border-2 border-black bg-white px-3 text-[11px] font-black uppercase tracking-[0.12em] text-black transition-all hover:border-green-600 hover:bg-green-600 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black';

function useLoginHref(lang: Locale) {
  const pathname = usePathname() ?? `/${lang}`;
  const isAuthPage = /\/(prihlaseni|registrace|obnova-hesla)(\/|$)/.test(pathname);
  return isAuthPage || pathname === `/${lang}` ? `/${lang}/prihlaseni` : `/${lang}/prihlaseni?next=${encodeURIComponent(pathname)}`;
}

/** Desktop: tlačítko Přihlásit se, nebo iniciály + jméno, odkaz Admin (jen staff) a Odhlásit se. */
export function NavbarAuthDesktop({ lang, dict }: { lang: Locale; dict: Dictionary['nav'] }) {
  const { status, user, profile, signOut } = useAuth();
  const loginHref = useLoginHref(lang);

  // Během načítání držíme místo, aby navigace neposkakovala.
  if (status === 'loading') return <span className="inline-block h-10 w-10" aria-hidden="true" />;

  if (status === 'anonymous' || !user) {
    return (
      <Link href={loginHref} className={iconButtonClass}>
        <LogIn size={16} aria-hidden="true" />
        <span className="hidden lg:inline">{dict.login}</span>
        <span className="sr-only lg:hidden">{dict.login}</span>
      </Link>
    );
  }

  const name = profile?.full_name || profile?.username || user.email || '';
  return (
    <div className="flex items-center gap-2">
      <span
        className="flex h-10 items-center gap-2 rounded-xl border-2 border-black bg-white pl-1 pr-1 text-black lg:pr-3 dark:border-white dark:bg-black dark:text-white"
        title={fmt(dict.signedInAs, { name })}
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-green-600 text-[11px] font-black text-white dark:bg-green-500 dark:text-black" aria-hidden="true">
          {initials(profile?.full_name, user.email)}
        </span>
        <span className="sr-only">{fmt(dict.signedInAs, { name })}</span>
        <span className="hidden max-w-[9rem] truncate text-xs font-bold lg:inline" aria-hidden="true">
          {name}
        </span>
      </span>
      {isStaff(profile) ? (
        <Link href={`/${lang}/admin`} className={iconButtonClass}>
          <LayoutDashboard size={16} aria-hidden="true" />
          <span>{dict.admin}</span>
        </Link>
      ) : null}
      <button type="button" onClick={() => void signOut().then(() => window.location.assign(`/${lang}`))} className={iconButtonClass} aria-label={dict.logout} title={dict.logout}>
        <LogOut size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Mobilní menu: stejné akce jako na desktopu, ve větším formátu. */
export function NavbarAuthMobile({ lang, dict, onNavigate }: { lang: Locale; dict: Dictionary['nav']; onNavigate: () => void }) {
  const { status, user, profile, signOut } = useAuth();
  const loginHref = useLoginHref(lang);
  const itemClass =
    'flex items-center gap-3 rounded-2xl border-2 border-black px-5 py-4 text-sm font-black uppercase tracking-[0.12em] text-black transition hover:border-green-600 hover:text-green-600 dark:border-white dark:text-white dark:hover:border-green-500 dark:hover:text-green-400';

  if (status === 'loading') return null;

  if (status === 'anonymous' || !user) {
    return (
      <Link href={loginHref} onClick={onNavigate} className={itemClass}>
        <LogIn size={18} aria-hidden="true" />
        {dict.login}
      </Link>
    );
  }

  const name = profile?.full_name || profile?.username || user.email || '';
  return (
    <div className="space-y-3 border-t-2 border-black pt-5 dark:border-white">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-600 text-xs font-black text-white dark:bg-green-500 dark:text-black" aria-hidden="true">
          {initials(profile?.full_name, user.email)}
        </span>
        <span className="min-w-0 truncate text-sm font-bold text-black dark:text-white">{fmt(dict.signedInAs, { name })}</span>
      </div>
      {isStaff(profile) ? (
        <Link href={`/${lang}/admin`} onClick={onNavigate} className={itemClass}>
          <LayoutDashboard size={18} aria-hidden="true" />
          {dict.admin}
        </Link>
      ) : null}
      <button
        type="button"
        onClick={() => {
          onNavigate();
          void signOut().then(() => window.location.assign(`/${lang}`));
        }}
        className={`${itemClass} w-full`}
      >
        <LogOut size={18} aria-hidden="true" />
        {dict.logout}
      </button>
    </div>
  );
}
