'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CalendarDays, Home, IdCard, ShoppingBag, UserCog } from 'lucide-react';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';

/** Dolní lišta se 5 záložkami, jen v Android aplikaci (User-Agent obsahuje PupenApp). V prohlížeči se nevykreslí. */
export default function AppTabBar() {
  const t = useDictionary().appTabs;
  const lang = useLang();
  const pathname = usePathname();
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(/PupenApp/.test(navigator.userAgent)), []);
  if (!inApp) return null;
  const tabs = [
    { key: 'home', label: t.home, href: `/${lang}`, Icon: Home },
    { key: 'events', label: t.events, href: `/${lang}/akce`, Icon: CalendarDays },
    { key: 'card', label: t.card, href: `/${lang}/aplikace`, Icon: IdCard },
    { key: 'shop', label: t.shop, href: `/${lang}/eshop`, Icon: ShoppingBag },
    { key: 'profile', label: t.profile, href: `/${lang}/clen?sekce=profil`, Icon: UserCog },
  ];
  return (
    <>
    <div className="h-16" aria-hidden="true" />
    <nav aria-label={t.label} className="fixed inset-x-0 bottom-0 z-50 flex border-t-2 border-black bg-white pb-[env(safe-area-inset-bottom)] dark:border-white dark:bg-black">
      {tabs.map(({ key, label, href, Icon }) => {
        const active = key === 'home' ? pathname === `/${lang}` : pathname.startsWith(href.split('?')[0]);
        return (
          <Link key={key} href={href} aria-current={active ? 'page' : undefined} className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-black uppercase tracking-[0.08em] ${active ? 'text-green-700 dark:text-green-400' : 'text-black dark:text-white'}`}>
            <Icon size={20} aria-hidden="true" />
            {label}
          </Link>
        );
      })}
    </nav>
    </>
  );
}
