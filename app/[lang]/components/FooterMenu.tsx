'use client';

import Link from 'next/link';
import { buildNavItems, useVisibleModules, useNavLinks } from '@/app/components/site/useVisibleModules';
import type { Dictionary, Locale } from '@/lib/dictionary-types';

/** Menu v patičce: stejné položky jako Navbar, jen moduly, které nejsou skryté. */
export default function FooterMenu({ lang, nav }: { lang: Locale; nav: Dictionary['nav'] }) {
  const items = buildNavItems(lang, nav, useVisibleModules(), useNavLinks());
  return (
    <ul className="space-y-3 text-sm">
      {items.map((item) => (
        <li key={item.key}>
          <Link href={item.href} className="text-white hover:text-green-500 transition duration-300">
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
