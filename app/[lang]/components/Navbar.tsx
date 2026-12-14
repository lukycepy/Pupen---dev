'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import Drawer from '@/app/components/ui/Drawer';
import ThemeToggleButton from '@/app/components/ThemeToggleButton';
import type { Dictionary, Locale } from '@/lib/dictionary-types';
import { NavbarAuthDesktop, NavbarAuthMobile } from './NavbarAuth';
import { SiteName } from '@/app/components/site/SiteText';

interface NavbarProps {
  lang: Locale;
  dict: Dictionary['nav'];
}

const utilityButtonClass =
  'inline-flex h-10 min-w-10 shrink-0 items-center justify-center rounded-xl border-2 border-black bg-white px-3 text-black transition-all hover:border-green-600 hover:bg-green-600 hover:text-white dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black';
const utilityGroupClass =
  'flex h-10 shrink-0 items-center gap-1 rounded-xl border-2 border-black bg-white p-1 text-black dark:border-white dark:bg-black dark:text-white';

export default function Navbar({ lang, dict }: NavbarProps) {
  const pathname = usePathname() ?? '';
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  useEffect(() => {
    setIsMenuOpen(false);
  }, [pathname]);

  // Sekce Akce / Novinky / O nás / Kontakt zatím žijí na homepage (kotvy). Až vznikne
  // samostatný modul, odkaz se přesměruje na jeho stránku.
  const items = [
    { key: 'home', href: `/${lang}`, label: dict.home },
    { key: 'events', href: `/${lang}#akce`, label: dict.events },
    { key: 'news', href: `/${lang}#novinky`, label: dict.news },
    { key: 'about', href: `/${lang}#o-nas`, label: dict.about },
    { key: 'contact', href: `/${lang}#kontakt`, label: dict.contact },
  ];
  const isHome = pathname === `/${lang}`;

  const switchLangHref = (next: Locale) => {
    const segments = pathname.split('/');
    if (segments.length < 2 || !segments[1]) return `/${next}`;
    segments[1] = next;
    return segments.join('/');
  };

  const langLinkClass = (active: boolean, size: 'md' | 'sm') =>
    `${size === 'md' ? 'px-2.5 py-1.5 text-[10px]' : 'px-2 py-1 text-[9px]'} rounded-lg font-black transition-all focus:outline-none focus:ring-2 focus:ring-green-500 ${
      active
        ? 'bg-green-600 text-white dark:bg-green-500 dark:text-black'
        : 'text-black hover:text-green-600 dark:text-white dark:hover:text-green-500'
    }`;

  const renderLangSwitch = (size: 'md' | 'sm') => (
    <div className={utilityGroupClass} role="group" aria-label={dict.language}>
      <Link href={switchLangHref('cs')} hrefLang="cs" aria-current={lang === 'cs' ? 'true' : undefined} className={langLinkClass(lang === 'cs', size)}>
        CZ
      </Link>
      <Link href={switchLangHref('en')} hrefLang="en" aria-current={lang === 'en' ? 'true' : undefined} className={langLinkClass(lang === 'en', size)}>
        EN
      </Link>
    </div>
  );

  return (
    <nav className="sticky top-0 z-[10001] w-full bg-white dark:bg-black border-b-2 border-black dark:border-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex justify-between items-center h-16">
          {/* LOGO */}
          <Link href={`/${lang}`} className="flex items-center gap-2 sm:gap-3 group shrink-0 mr-4">
            <div className="relative flex h-8 w-8 items-center justify-center rounded-full transition duration-300 group-hover:scale-105 sm:h-9 sm:w-9">
              <Image src="/logo.png" alt={dict.logoAlt} fill sizes="36px" className="logo-outline object-contain" />
            </div>
            <span className="hidden sm:inline max-w-[180px] truncate font-bold text-base tracking-tight text-black transition group-hover:text-green-600 sm:text-lg md:max-w-[140px] xl:max-w-none dark:text-white">
              <SiteName fallback="Studentský spolek Pupen, z.s." />
            </span>
          </Link>

          {/* DESKTOP MENU */}
          <div className="hidden xl:flex items-center gap-5">
            {items.map((item) => {
              const active = item.key === 'home' && isHome;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`relative text-xs font-black uppercase tracking-[0.2em] transition-all duration-300 py-2 group whitespace-nowrap ${
                    active ? 'text-green-600' : 'text-black hover:text-green-600 dark:text-white dark:hover:text-green-500'
                  }`}
                >
                  {item.label}
                  <span
                    className={`absolute bottom-0 left-0 w-full h-0.5 bg-green-600 transition-all duration-300 transform origin-left ${
                      active ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-100'
                    }`}
                  />
                </Link>
              );
            })}
          </div>

          {/* ACTION BUTTONS */}
          <div className="hidden md:flex items-center gap-2">
            {renderLangSwitch('md')}
            <ThemeToggleButton className={utilityButtonClass} labelToLight={dict.themeToLight} labelToDark={dict.themeToDark} />
            <NavbarAuthDesktop lang={lang} dict={dict} />
            <Link
              href={`/${lang}#kontakt`}
              className="hidden lg:inline-flex h-11 items-center justify-center whitespace-nowrap rounded-2xl border-2 border-green-600 bg-green-600 px-5 text-[11px] font-black uppercase tracking-[0.12em] text-white transition-all hover:border-green-500 hover:bg-green-500"
            >
              {dict.join}
            </Link>
          </div>

          {/* MOBILNÍ OVLÁDÁNÍ */}
          <div className="md:hidden flex items-center gap-3">
            <ThemeToggleButton
              className={utilityButtonClass}
              testId="accessibility-theme-toggle-mobile"
              labelToLight={dict.themeToLight}
              labelToDark={dict.themeToDark}
            />
            {renderLangSwitch('sm')}
            <button
              type="button"
              onClick={() => setIsMenuOpen((v) => !v)}
              className={`${utilityButtonClass} p-2 focus:ring-2 focus:ring-green-500 focus:outline-none`}
              aria-label={isMenuOpen ? dict.closeMenu : dict.openMenu}
              aria-expanded={isMenuOpen}
            >
              {isMenuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>

          {/* TABLET (md–xl): hamburger pro položky menu */}
          <div className="hidden md:flex xl:hidden items-center ml-2">
            <button
              type="button"
              onClick={() => setIsMenuOpen((v) => !v)}
              className={`${utilityButtonClass} p-2 focus:ring-2 focus:ring-green-500 focus:outline-none`}
              aria-label={isMenuOpen ? dict.closeMenu : dict.openMenu}
              aria-expanded={isMenuOpen}
            >
              {isMenuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>
      </div>

      {/* MOBILNÍ MENU */}
      {isMenuOpen && (
        <Drawer
          open={isMenuOpen}
          onClose={() => setIsMenuOpen(false)}
          side="top"
          lockScroll={false}
          overlayClassName="xl:hidden fixed inset-0 z-[9998] flex"
          backdropClassName="absolute inset-0 bg-black/40"
          panelClassName="relative w-full mt-16 h-[calc(100dvh-4rem)] bg-white dark:bg-black border-t-2 border-black dark:border-white animate-in slide-in-from-top-10 duration-500 overflow-y-auto overscroll-contain touch-pan-y"
        >
          <div className="flex flex-col p-5 sm:p-8 space-y-5 text-black dark:text-white pb-[max(2rem,env(safe-area-inset-bottom))]">
            {items.map((item) => {
              const active = item.key === 'home' && isHome;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  onClick={() => setIsMenuOpen(false)}
                  className={`flex items-center gap-4 text-base font-black uppercase tracking-[0.12em] ${
                    active ? 'text-green-600 dark:text-green-400' : 'text-black dark:text-white hover:text-green-600 dark:hover:text-green-400'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <NavbarAuthMobile lang={lang} dict={dict} onNavigate={() => setIsMenuOpen(false)} />
            <Link
              href={`/${lang}#kontakt`}
              onClick={() => setIsMenuOpen(false)}
              className="bg-green-600 text-white px-6 py-5 rounded-2xl font-black text-center mt-6 border-2 border-green-600 hover:border-green-500"
            >
              {dict.joinLong}
            </Link>
          </div>
        </Drawer>
      )}
    </nav>
  );
}
