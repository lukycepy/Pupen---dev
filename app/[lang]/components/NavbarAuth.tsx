'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, IdCard, LayoutDashboard, LogOut, UserPlus } from 'lucide-react';
import Popover from '@/app/components/ui/Popover';
import { useAuth } from '@/app/context/AuthContext';
import { useVisibleModules } from '@/app/components/site/useVisibleModules';
import type { Dictionary, Locale } from '@/lib/dictionary-types';
import UserAvatar from '@/app/components/ui/UserAvatar';
import { fmt, initials } from '@/lib/format';
import { isStaff } from '@/lib/rbac';

const iconButtonClass =
  'inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border-2 border-black bg-white px-3 text-[11px] font-black uppercase tracking-[0.12em] text-black transition-all hover:border-green-600 hover:bg-green-600 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black';

const joinButtonClass =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border-2 border-green-600 bg-green-600 px-4 text-[11px] font-black uppercase tracking-[0.12em] text-white transition-all hover:border-green-500 hover:bg-green-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-green-500 dark:bg-green-500 dark:text-black dark:hover:border-green-400 dark:hover:bg-green-400';

const menuItemClass =
  'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-black transition hover:bg-green-600 hover:text-white focus:outline-none focus-visible:bg-green-600 focus-visible:text-white dark:text-white dark:hover:bg-green-500 dark:hover:text-black dark:focus-visible:bg-green-500 dark:focus-visible:text-black';

function signOutAndGoHome(signOut: () => Promise<void>, lang: Locale) {
  void signOut().then(() => window.location.assign(`/${lang}`));
}

/**
 * Desktop: nepřihlášený vidí „Přihlásit se“, přihlášený jeden kompaktní prvek (iniciály + jméno) s nabídkou
 * Členský portál (jen když modul members není skrytý), Administrace (jen staff) a Odhlásit se.
 */
export function NavbarAuthDesktop({ lang, dict }: { lang: Locale; dict: Dictionary['nav'] }) {
  const { status, user, profile, signOut } = useAuth();
  const showMembers = useVisibleModules().has('members');
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const menuId = React.useId();

  // Během načítání držíme místo, aby navigace neposkakovala.
  if (status === 'loading') return <span className="inline-block h-10 w-10 shrink-0" aria-hidden="true" />;

  if (status === 'anonymous' || !user) {
    return (
      <Link href={`/${lang}/prihlaska`} className={joinButtonClass}>
        <UserPlus size={16} aria-hidden="true" />
        <span>{dict.join}</span>
      </Link>
    );
  }

  const name = profile?.full_name || profile?.username || user.email || '';
  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        aria-label={fmt(dict.userMenu, { name })}
        className="flex h-10 shrink-0 items-center gap-2 rounded-xl border-2 border-black bg-white pl-1 pr-2 text-black transition hover:border-green-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500"
      >
        <UserAvatar userId={user.id} text={initials(profile?.full_name, user.email)} className="flex h-7 w-7 items-center justify-center rounded-lg bg-green-600 text-[11px] font-black text-white dark:bg-green-500 dark:text-black" />
        <span className="hidden max-w-[8rem] truncate text-xs font-bold 2xl:inline" aria-hidden="true">
          {name}
        </span>
        <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchorRef} placement="bottom-end" zIndex={10002}>
        <div id={menuId} role="menu" aria-label={fmt(dict.userMenu, { name })} className="w-64 space-y-1 p-2">
          <div className="border-b-2 border-black px-3 pb-3 pt-2 dark:border-white">
            <p className="truncate text-sm font-extrabold text-black dark:text-white">{name}</p>
            {user.email && user.email !== name ? <p className="truncate text-xs font-medium text-stone-500 dark:text-stone-400">{user.email}</p> : null}
          </div>
          {showMembers ? (
            <Link role="menuitem" href={`/${lang}/clen`} onClick={() => setOpen(false)} className={menuItemClass}>
              <IdCard size={16} aria-hidden="true" />
              {dict.members}
            </Link>
          ) : null}
          {isStaff(profile) ? (
            <Link role="menuitem" href={`/${lang}/admin`} onClick={() => setOpen(false)} className={menuItemClass}>
              <LayoutDashboard size={16} aria-hidden="true" />
              {dict.adminLong}
            </Link>
          ) : null}
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              signOutAndGoHome(signOut, lang);
            }}
            className={`${menuItemClass} text-red-700 dark:text-red-400`}
          >
            <LogOut size={16} aria-hidden="true" />
            {dict.logout}
          </button>
        </div>
      </Popover>
    </>
  );
}

/** Mobilní menu: stejné akce jako na desktopu, ve větším formátu. */
export function NavbarAuthMobile({ lang, dict, onNavigate }: { lang: Locale; dict: Dictionary['nav']; onNavigate: () => void }) {
  const { status, user, profile, signOut } = useAuth();
  const showMembers = useVisibleModules().has('members');
  const itemClass =
    'flex items-center gap-3 rounded-2xl border-2 border-black px-5 py-4 text-sm font-black uppercase tracking-[0.12em] text-black transition hover:border-green-600 hover:text-green-600 dark:border-white dark:text-white dark:hover:border-green-500 dark:hover:text-green-400';

  if (status === 'loading') return null;

  if (status === 'anonymous' || !user) {
    return (
      <Link href={`/${lang}/prihlaska`} onClick={onNavigate} className={`${itemClass} border-green-600 bg-green-600 !text-white hover:!text-white dark:border-green-500 dark:bg-green-500 dark:!text-black`}>
        <UserPlus size={18} aria-hidden="true" />
        {dict.join}
      </Link>
    );
  }

  const name = profile?.full_name || profile?.username || user.email || '';
  return (
    <div className="space-y-3 border-t-2 border-black pt-5 dark:border-white">
      <div className="flex items-center gap-3">
        <UserAvatar userId={user.id} text={initials(profile?.full_name, user.email)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-green-600 text-xs font-black text-white dark:bg-green-500 dark:text-black" />
        <span className="min-w-0 truncate text-sm font-bold text-black dark:text-white">{fmt(dict.signedInAs, { name })}</span>
      </div>
      {showMembers ? (
        <Link href={`/${lang}/clen`} onClick={onNavigate} className={itemClass}>
          <IdCard size={18} aria-hidden="true" />
          {dict.members}
        </Link>
      ) : null}
      {isStaff(profile) ? (
        <Link href={`/${lang}/admin`} onClick={onNavigate} className={itemClass}>
          <LayoutDashboard size={18} aria-hidden="true" />
          {dict.adminLong}
        </Link>
      ) : null}
      <button
        type="button"
        onClick={() => {
          onNavigate();
          signOutAndGoHome(signOut, lang);
        }}
        className={`${itemClass} w-full`}
      >
        <LogOut size={18} aria-hidden="true" />
        {dict.logout}
      </button>
    </div>
  );
}
