'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import type { ContentModule } from '@/lib/content';
import type { Dictionary, Locale } from '@/lib/dictionary-types';
import { fmt } from '@/lib/format';

/**
 * Chybová obrazovka 404 / 500 v grafice Pupenu (WEB-029). Rychlé odkazy vedou jen na moduly, které nejsou skryté
 * (načtou se z /api/site/modules, bez nich zůstane hlavní stránka a ochrana osobních údajů).
 */
export default function ErrorScreen({
  kind,
  lang,
  dict,
  digest,
  onRetry,
  children,
}: {
  kind: '404' | '500';
  lang: Locale;
  dict: Dictionary;
  digest?: string;
  onRetry?: () => void;
  children?: React.ReactNode;
}) {
  const [modules, setModules] = useState<ContentModule[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/site/modules', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { modules: [] }))
      .then((data: { modules?: ContentModule[] }) => {
        if (!cancelled) setModules(Array.isArray(data.modules) ? data.modules : []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const title = kind === '404' ? dict.notFound.title : dict.errorPage.title;
  const description = kind === '404' ? dict.notFound.description : dict.errorPage.description;
  const links: { href: string; label: string }[] = [
    { href: `/${lang}`, label: dict.notFoundLinks.home },
    ...(modules.includes('events') ? [{ href: `/${lang}/akce`, label: dict.nav.events }] : []),
    ...(modules.includes('news') ? [{ href: `/${lang}/aktuality`, label: dict.nav.news }] : []),
    ...(modules.includes('faq') ? [{ href: `/${lang}/faq`, label: dict.nav.faq }] : []),
    ...(modules.includes('contact') ? [{ href: `/${lang}/kontakt`, label: dict.notFoundLinks.contact }] : []),
    { href: `/${lang}/ochrana-osobnich-udaju`, label: dict.notFoundLinks.privacy },
  ];
  const darkButton =
    'flex items-center gap-3 rounded-xl border-2 border-black bg-black px-8 py-4 font-bold text-white transition-all hover:border-green-600 hover:bg-green-600 hover:text-white active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 dark:border-white dark:bg-white dark:text-black dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black dark:focus-visible:ring-offset-black';

  return (
    <div className="flex min-h-[80vh] items-center justify-center bg-white p-6 font-sans text-black dark:bg-black dark:text-white">
      <div className="w-full max-w-3xl">
        <div className="rounded-[2.5rem] border-2 border-black bg-white p-8 text-center md:p-16 dark:border-white dark:bg-black">
          <div className="mb-10 flex justify-center">
            <Link href={`/${lang}`} className="transition-transform duration-300 hover:scale-105">
              <Image src="/logo.png" alt={dict.nav.logoAlt} width={56} height={56} className="rounded-full border-2 border-black object-cover dark:border-white" />
            </Link>
          </div>
          <div className="space-y-6">
            <div className="flex flex-col items-center">
              <span className="mb-4 rounded-full border-2 border-black px-3 py-1 text-[10px] font-black uppercase tracking-[0.3em] dark:border-white">
                {kind === '404' ? 'Error 404' : dict.errorPage.badge}
              </span>
              <h1 className="mb-4 text-4xl font-black leading-none tracking-tighter md:text-6xl">{title}</h1>
            </div>
            <p className="mx-auto max-w-md text-lg font-medium leading-relaxed md:text-xl">{description}</p>
            {digest ? <p className="font-mono text-xs font-bold text-stone-600 dark:text-stone-400">{fmt(dict.errorPage.reference, { code: digest })}</p> : null}
            <div className="flex flex-col items-center justify-center gap-3 pt-6 sm:flex-row">
              {onRetry ? (
                <button type="button" onClick={onRetry} className={darkButton}>
                  <RefreshCw size={20} aria-hidden="true" />
                  {dict.errorPage.retry}
                </button>
              ) : null}
              <Link href={`/${lang}`} className={darkButton}>
                <ArrowLeft size={20} aria-hidden="true" />
                {kind === '404' ? dict.notFound.backBtn : dict.errorPage.backHome}
              </Link>
            </div>
            <nav aria-label={dict.notFoundLinks.label} className="flex flex-wrap justify-center gap-2 pt-4">
              {links.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className="rounded-full border-2 border-black px-4 py-2 text-xs font-black uppercase tracking-widest transition hover:border-green-600 hover:bg-green-600 hover:text-white dark:border-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black"
                >
                  {l.label}
                </Link>
              ))}
            </nav>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Po novém nasazení mohou chybět staré chunky: jednou zkusíme tvrdý reload. */
export function useChunkReload(error: Error | undefined) {
  useEffect(() => {
    const message = (error?.message || '').toLowerCase();
    if (error?.name === 'ChunkLoadError' || message.includes('failed to load chunk') || message.includes('dynamically imported module')) {
      if (!sessionStorage.getItem('chunk_reloaded')) {
        sessionStorage.setItem('chunk_reloaded', 'true');
        window.location.reload();
      }
    }
  }, [error]);
}
