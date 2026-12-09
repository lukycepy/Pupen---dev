'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';

// Stránky, které mají vlastní samostatný layout bez hlavního webu
// (navbar, banner, patička, cookie lišta, FAQ widget).
const CHROMELESS_SUFFIXES = ['/info', '/odstavka'];

export function isChromelessPath(pathname: string | null | undefined) {
  const path = String(pathname || '');
  const suffix = path.replace(/^\/(cs|en)(?=\/|$)/, '') || '/';
  return CHROMELESS_SUFFIXES.some((s) => suffix === s || suffix.startsWith(`${s}/`));
}

/**
 * Vykreslí obsah jen mimo „chromeless“ stránky. usePathname je dostupný už při
 * SSR, takže navbar se na /[lang]/info vůbec nevyrenderuje (žádné problikávání).
 */
export default function PublicChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (isChromelessPath(pathname)) return null;
  return <>{children}</>;
}
