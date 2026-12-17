'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { ChevronDown, Menu, X } from 'lucide-react';
import Popover from '@/app/components/ui/Popover';
import { useAuth } from '@/app/context/AuthContext';
import Drawer from '@/app/components/ui/Drawer';
import ThemeToggleButton from '@/app/components/ThemeToggleButton';
import type { Dictionary, Locale } from '@/lib/dictionary-types';
import { NavbarAuthDesktop, NavbarAuthMobile } from './NavbarAuth';
import { SiteName } from '@/app/components/site/SiteText';
import { buildNavItems, isActiveNav, useVisibleModules, useNavLinks } from '@/app/components/site/useVisibleModules';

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
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const moreId = React.useId();
  const { status } = useAuth();
  // „Přidej se“ je výzva pro nepřihlášené návštěvníky; přihlášený má vpravo uživatelské menu.
  const showJoin = status === 'anonymous';

  useEffect(() => {
    setIsMenuOpen(false);
    setMoreOpen(false);
  }, [pathname]);

  // Odkazy jen na moduly, které nejsou skryté (WEB-053). Desktop: hlavní položky + vedlejší v nabídce „Více“,
  // mobilní menu všechny.
  const items = buildNavItems(lang, dict, useVisibleModules(), useNavLinks());
  const primaryItems = items.filter((item) => item.primary);
  const secondaryItems = items.filter((item) => !item.primary);
  const secondaryActive = secondaryItems.some((item) => isActiveNav(item, pathname, lang));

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
    <nav aria-label={dict.mainLabel} className="sticky top-0 z-[10001] w-full print:hidden bg-white dark:bg-black border-b-2 border-black dark:border-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex h-16 items-center justify-between gap-3">
          {/* LOGO */}
          <Link href={`/${lang}`} className="group flex min-w-0 shrink-0 items-center gap-2 sm:gap-3">
            <div className="relative flex h-8 w-8 items-center justify-center rounded-full transition duration-300 group-hover:scale-105 sm:h-9 sm:w-9">
              <Image src="/logo.png" alt={dict.logoAlt} fill sizes="36px" className="logo-outline object-contain" />
            </div>
            {/* Krátký tvar značky: celý název se do hlavičky vedle menu nevejde, tak se nikdy neořezává na „Studentský spol…“. Celý název čtou čtečky a je v patičce. */}
            <span className="hidden whitespace-nowrap text-base font-extrabold tracking-tight text-black transition group-hover:text-green-600 sm:inline sm:text-lg dark:text-white dark:group-hover:text-green-400" aria-hidden="true">
              Pupen
            </span>
            <span className="sr-only">
              <SiteName fallback="Studentský spolek Pupen, z.s." />
            </span>
          </Link>

          {/* DESKTOP MENU: min-w-0 + whitespace-nowrap, aby se položky nesrážely s přepínači vpravo */}
          <div className="hidden min-w-0 flex-1 items-center justify-center gap-4 px-4 xl:flex 2xl:gap-6">
            {primaryItems.map((item) => {
              const active = isActiveNav(item, pathname, lang);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`relative shrink-0 whitespace-nowrap py-2 text-xs font-black uppercase tracking-[0.14em] transition-all duration-300 group ${
                    active ? 'text-green-700 dark:text-green-400' : 'text-black hover:text-green-700 dark:text-white dark:hover:text-green-400'
                  }`}
                >
                  {item.label}
                  <span
                    className={`absolute bottom-0 left-0 h-0.5 w-full origin-left transform bg-green-600 transition-all duration-300 dark:bg-green-500 ${
                      active ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-100'
                    }`}
                  />
                </Link>
              );
            })}
            {secondaryItems.length ? (
              <>
                <button
                  ref={moreRef}
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  aria-expanded={moreOpen}
                  aria-haspopup="menu"
                  aria-controls={moreOpen ? moreId : undefined}
                  className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap py-2 text-xs font-black uppercase tracking-[0.14em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
                    secondaryActive ? 'text-green-700 dark:text-green-400' : 'text-black hover:text-green-700 dark:text-white dark:hover:text-green-400'
                  }`}
                >
                  {dict.more}
                  <ChevronDown size={14} className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                <Popover open={moreOpen} onClose={() => setMoreOpen(false)} anchorRef={moreRef} placement="bottom-center" zIndex={10002}>
                  <div id={moreId} role="menu" aria-label={dict.more} className="w-56 space-y-1 p-2">
                    {secondaryItems.map((item) => {
                      const active = isActiveNav(item, pathname, lang);
                      return (
                        <Link
                          key={item.key}
                          role="menuitem"
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => setMoreOpen(false)}
                          className={`block rounded-xl px-3 py-2.5 text-xs font-black uppercase tracking-[0.12em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
                            active
                              ? 'bg-green-600 text-white dark:bg-green-500 dark:text-black'
                              : 'text-black hover:bg-green-600 hover:text-white dark:text-white dark:hover:bg-green-500 dark:hover:text-black'
                          }`}
                        >
                          {item.label}
                        </Link>
                      );
                    })}
                  </div>
                </Popover>
              </>
            ) : null}
          </div>

          {/* ACTION BUTTONS */}
          <div className="hidden shrink-0 items-center gap-2 md:flex">
            {renderLangSwitch('md')}
            <ThemeToggleButton className={utilityButtonClass} labelToLight={dict.themeToLight} labelToDark={dict.themeToDark} />
            <NavbarAuthDesktop lang={lang} dict={dict} />
            {showJoin ? (
              <Link
                href={`/${lang}#kontakt`}
                className="hidden h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border-2 border-green-600 bg-green-600 px-4 text-[11px] font-black uppercase tracking-[0.12em] text-white transition-all hover:border-green-500 hover:bg-green-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 2xl:inline-flex dark:border-green-500 dark:bg-green-500 dark:text-black dark:hover:bg-green-400"
              >
                {dict.join}
              </Link>
            ) : null}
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
              const active = isActiveNav(item, pathname, lang);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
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
            {showJoin ? (
              <Link
                href={`/${lang}#kontakt`}
                onClick={() => setIsMenuOpen(false)}
                className="mt-6 rounded-2xl border-2 border-green-600 bg-green-600 px-6 py-5 text-center font-black text-white hover:border-green-500 dark:border-green-500 dark:bg-green-500 dark:text-black"
              >
                {dict.joinLong}
              </Link>
            ) : null}
          </div>
        </Drawer>
      )}
    </nav>
  );
}
