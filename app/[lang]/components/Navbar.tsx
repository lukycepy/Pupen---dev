'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { 
  Menu, X, Calendar, FileText, 
  ChevronDown, BookOpen, ShieldCheck, Users, Tag, Clock, PenTool, BrainCircuit, Briefcase, HelpCircle, KeyRound, Siren, Archive, LifeBuoy, Image as ImageIcon, HeartHandshake, Handshake, Map, ShoppingBag, Bus, Utensils, GraduationCap, School
} from 'lucide-react';
import Image from 'next/image';
import Drawer from '@/app/components/ui/Drawer';
import Popover from '@/app/components/ui/Popover';
import ThemeToggleButton from '@/app/components/ThemeToggleButton';
import type { Dictionary } from '@/lib/dictionary-types';
import type { SitePageVisibilityConfig } from '@/types/search';
import { getCachedPublicSiteConfig } from '@/lib/site/public-config-client';
import { SearchTriggerButton } from '@/app/components/CommandPalette';
import { SITE_PAGES, buildDefaultPagesConfig } from '@/lib/site/pages-registry';

interface NavbarProps {
  lang: string;
  dict: Dictionary['nav'];
  initialPages?: Record<string, SitePageVisibilityConfig> | null;
}

type NavToolCopy = {
  title?: string;
  sub?: string;
};

type NavToolsDictionary = Partial<Record<string, NavToolCopy>> & {
  dropdownTitle?: string;
};

export default function Navbar({ lang, dict, initialPages }: NavbarProps) {
  const t = dict;
  const navTools = (t?.tools && typeof t.tools === 'object' ? t.tools : {}) as NavToolsDictionary;
  const toolsTitle = navTools?.dropdownTitle || (lang === 'en' ? 'Tools' : 'Nástroje');
  const navHome = t?.home || (lang === 'en' ? 'Home' : 'Domů');
  const navEvents = t?.events || (lang === 'en' ? 'Events' : 'Akce');
  const navNews = t?.news || (lang === 'en' ? 'News' : 'Novinky');
  const utilityButtonClass =
    'inline-flex h-10 min-w-10 shrink-0 items-center justify-center rounded-xl border-2 border-black bg-white px-3 text-black transition-all hover:border-green-600 hover:bg-green-600 hover:text-white dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black';
  const utilityGroupClass =
    'flex h-10 shrink-0 items-center gap-1 rounded-xl border-2 border-black bg-white p-1 text-black dark:border-white dark:bg-black dark:text-white';

  const humanizeSlug = (s: string) => String(s || '').replace(/-/g, ' ');

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const [canteenPublic, setCanteenPublic] = useState(false);
  useEffect(() => {
    fetch('/api/menu?probe=1')
      .then((r) => r.json())
      .then((j) => setCanteenPublic(!!j?.enabled))
      .catch(() => setCanteenPublic(false));
  }, []);
  // Viditelnost stránek přichází z SSR (layout), takže položky menu jsou stabilní
  // od prvního vykreslení. Klientský fetch je jen záloha, když SSR data chybí.
  const [sitePages, setSitePages] = useState<Record<string, SitePageVisibilityConfig>>(
    () => initialPages || (buildDefaultPagesConfig() as Record<string, SitePageVisibilityConfig>),
  );
  // true = konfigurace stránek je ze serveru (včetně příznaků modulů), ne jen výchozí záloha.
  const [pagesFromServer, setPagesFromServer] = useState(!!initialPages);

  useEffect(() => {
    if (initialPages) return;
    let mounted = true;
    (async () => {
      try {
        const json = await getCachedPublicSiteConfig();
        const pages = json?.config?.pages;
        if (mounted && pages && typeof pages === 'object') {
          setSitePages(pages as Record<string, SitePageVisibilityConfig>);
          setPagesFromServer(true);
        }
      } catch {}
    })();
    return () => {
      mounted = false;
    };
  }, [initialPages]);

  const pathname = usePathname() ?? '';
  const toolsRef = useRef<HTMLDivElement>(null);
  const toolsHoverTimer = useRef<number | null>(null);
  const toolsHoverOpenedAt = useRef(0);
  const clearToolsHoverTimer = () => {
    if (toolsHoverTimer.current !== null) {
      window.clearTimeout(toolsHoverTimer.current);
      toolsHoverTimer.current = null;
    }
  };
  const openToolsOnHover = () => {
    clearToolsHoverTimer();
    setIsToolsOpen((v) => {
      if (!v) toolsHoverOpenedAt.current = Date.now();
      return true;
    });
  };
  const closeToolsAfterHover = () => {
    clearToolsHoverTimer();
    toolsHoverTimer.current = window.setTimeout(() => setIsToolsOpen(false), 200);
  };
  useEffect(() => () => clearToolsHoverTimer(), []);

  useEffect(() => {
    setIsMenuOpen(false);
    setIsToolsOpen(false);
  }, [pathname]);

  const TOOL_ICON_BY_SLUG: Record<string, React.ReactNode> = {
    'ztraty-a-nalezy': <KeyRound size={18} />,
    sos: <Siren size={18} />,
    'schranka-duvery': <LifeBuoy size={18} />,
    predmety: <BookOpen size={18} />,
    harmonogram: <Calendar size={18} />,
    pruvodce: <ShieldCheck size={18} />,
    partaci: <Users size={18} />,
    archiv: <Archive size={18} />,
    galerie: <ImageIcon size={18} />,
    daruj: <HeartHandshake size={18} />,
    merch: <ShoppingBag size={18} />,
    partnerstvi: <Handshake size={18} />,
    slevy: <Tag size={18} />,
    'oteviraci-doba': <Clock size={18} />,
    blog: <PenTool size={18} />,
    kvizy: <BrainCircuit size={18} />,
    kariera: <Briefcase size={18} />,
    faq: <HelpCircle size={18} />,
    changelog: <FileText size={18} />,
    support: <LifeBuoy size={18} />,
    roadmap: <Map size={18} />,
    doprava: <Bus size={18} />,
    menza: <Utensils size={18} />,
    doucovani: <GraduationCap size={18} />,
    uchazeci: <School size={18} />,
  };

  const TOOL_KEY_BY_SLUG: Record<string, string> = {
    'ztraty-a-nalezy': 'lostFound',
    sos: 'sos',
    'schranka-duvery': 'trustbox',
    predmety: 'subjects',
    harmonogram: 'schedule',
    pruvodce: 'guide',
    partaci: 'partners',
    archiv: 'archive',
    galerie: 'gallery',
    daruj: 'donate',
    partnerstvi: 'partnership',
    slevy: 'discounts',
    'oteviraci-doba': 'hours',
    blog: 'blog',
    kvizy: 'quizzes',
    kariera: 'jobs',
    faq: 'faq',
    doprava: 'transit',
    menza: 'canteen',
    doucovani: 'tutoring',
    uchazeci: 'applicants',
  };

  const toolTitle = (tool: { key: string; slug: string }) => navTools?.[tool.key]?.title || humanizeSlug(tool.slug);

  // Schránka důvěry: je-li zapnutý modul bezpečné anonymní schránky (schranka_anon), vede odkaz
  // rovnou na ni; původní formulář zůstává jen jako záloha, když je modul skrytý.
  const anonTrustBoxOn = pagesFromServer && sitePages?.['anonymni-schranka']?.enabled !== false;
  const TOOLS = SITE_PAGES
    .filter((page) => page.group === 'Nástroje')
    .map((page) => ({
      href: `/${page.slug === 'schranka-duvery' && anonTrustBoxOn ? 'anonymni-schranka' : page.slug}`,
      slug: page.slug,
      icon: TOOL_ICON_BY_SLUG[page.slug] || <FileText size={18} />,
      key: page.toolKey || TOOL_KEY_BY_SLUG[page.slug] || page.slug,
    }));

  const isPathActive = (href: string) => pathname === `/${lang}${href}` || pathname.startsWith(`/${lang}${href}/`);
  const isToolPathActive = (slug: string) => {
    const tool = TOOLS.find((x) => x.slug === slug);
    return isPathActive(tool ? tool.href : `/${slug}`);
  };

  const isToolsSectionActive = TOOLS.some((tool) => isPathActive(tool.href));

  const isPageEnabled = (slug: string) => {
    const cfg = sitePages?.[slug];
    if (!cfg) return true;
    return cfg.enabled !== false;
  };
  const showInNavbar = (slug: string) => {
    const cfg = sitePages?.[slug];
    if (!cfg) return true;
    return cfg.navbar !== false;
  };
  const showInTools = (slug: string) => {
    const cfg = sitePages?.[slug];
    if (!cfg) return true;
    return cfg.tools !== false;
  };
  const visibleTools = TOOLS.filter((tool) => isPageEnabled(tool.slug) && showInTools(tool.slug) && (tool.slug !== 'menza' || canteenPublic));
  // Šířka a počet sloupců podle počtu položek: 1–3 → úzký jeden sloupec, 4+ → dva sloupce.
  const toolsCompact = visibleTools.length <= 3;

  // Funkce pro změnu jazyka v aktuální URL
  const getTransliteratedPath = (newLang: string) => {
    if (!pathname) return `/${newLang}`;
    const segments = pathname.split('/');
    segments[1] = newLang; // Nahradí cs za en nebo naopak
    return segments.join('/');
  };

  // Hide navbar in admin and member portal
  const isAppSection = pathname.includes('/admin') || pathname.includes('/clen') || pathname.includes('/odstavka');
  if (isAppSection) return null;

  return (
    <nav className="sticky top-0 z-[10001] w-full bg-white dark:bg-black border-b-2 border-black dark:border-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex justify-between items-center h-16">
          
          {/* LOGO */}
          <Link href={`/${lang}`} className="flex items-center gap-2 sm:gap-3 group shrink-0 mr-4">
            <div className="relative flex h-8 w-8 items-center justify-center rounded-full transition duration-300 group-hover:scale-105 sm:h-9 sm:w-9">
              <Image 
                src="/logo.png" 
                alt="Logo Spolek Pupen" 
                fill
                className="logo-outline object-contain"
              />
            </div>
            <span className="hidden sm:inline max-w-[180px] truncate font-bold text-base tracking-tight text-black transition group-hover:text-green-600 sm:max-w-none sm:text-lg dark:text-white">
              Studentský spolek Pupen, z.s.
            </span>
          </Link>

          {/* DESKTOP MENU */}
          <div className="hidden xl:flex items-center gap-5 font-medium text-[13px] tracking-normal text-black dark:text-white">
            {[ 
              { slug: 'home', href: `/${lang}`, label: navHome, active: pathname === `/${lang}` },
              { slug: 'akce', href: `/${lang}/akce`, label: navEvents, active: pathname.includes('/akce') },
              { slug: 'novinky', href: `/${lang}/novinky`, label: navNews, active: pathname.includes('/novinky') },
            ]
              .filter((item) => item.slug === 'home' || (isPageEnabled(item.slug) && showInNavbar(item.slug)))
              .map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`relative text-xs font-black uppercase tracking-[0.2em] transition-all duration-300 py-2 group whitespace-nowrap ${
                  item.active 
                    ? 'text-green-600' 
                    : 'text-black hover:text-green-600 dark:text-white dark:hover:text-green-500'
                }`}
              >
                {item.label}
                <span className={`absolute bottom-0 left-0 w-full h-0.5 bg-green-600 transition-all duration-300 transform origin-left ${
                  item.active ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-100'
                }`} />
              </Link>
            ))}
            
            {/* TOOLS DROPDOWN */}
            <div 
              ref={toolsRef}
              className="relative"
              onMouseEnter={openToolsOnHover}
              onMouseLeave={closeToolsAfterHover}
            >
              <button 
                type="button"
                onClick={() => {
                  clearToolsHoverTimer();
                  // Klik hned po otevření hoverem menu nezavírá (jinak by se „neotevřelo“).
                  if (Date.now() - toolsHoverOpenedAt.current < 400) {
                    setIsToolsOpen(true);
                    return;
                  }
                  setIsToolsOpen((v) => !v);
                }}
                aria-haspopup="menu"
                aria-expanded={isToolsOpen}
                className={`relative group flex items-center gap-1.5 text-xs font-black uppercase tracking-[0.2em] transition-all duration-300 py-2 whitespace-nowrap ${
                  isToolsOpen || isToolsSectionActive ? 'text-green-600' : 'text-black hover:text-green-600 dark:text-white dark:hover:text-green-500'
                }`}
              >
                {toolsTitle}
                <ChevronDown size={14} className={`transition-transform duration-300 ${isToolsOpen ? 'rotate-180' : ''}`} />
                <span className={`absolute bottom-0 left-0 w-full h-0.5 bg-green-600 transition-all duration-300 transform origin-left ${
                  isToolsOpen || isToolsSectionActive ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-100'
                }`} />
              </button>
              
              {isToolsOpen && (
                <Popover
                  open={isToolsOpen}
                  onClose={() => setIsToolsOpen(false)}
                  anchorRef={toolsRef}
                  placement="bottom-center"
                  offset={10}
                  zIndex={10050}
                  onPanelMouseEnter={openToolsOnHover}
                  onPanelMouseLeave={closeToolsAfterHover}
                  panelClassName={`${toolsCompact ? 'w-72' : 'w-[34rem]'} max-w-[calc(100vw-1rem)] rounded-xl border border-stone-200 bg-white p-2 shadow-lg shadow-black/5 dark:border-stone-800 dark:bg-stone-950 dark:shadow-black/40 animate-in fade-in slide-in-from-top-1 duration-200`}
                >
                  <div className={`grid gap-1 ${toolsCompact ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {visibleTools.map((tool) => (
                      <Link 
                        key={tool.href}
                        href={`/${lang}${tool.href}`} 
                        className={`group/tool flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors ${
                          isToolPathActive(tool.slug)
                            ? 'bg-green-50 dark:bg-green-950/60'
                            : 'hover:bg-stone-100 dark:hover:bg-stone-900'
                        }`}
                        onClick={() => setIsToolsOpen(false)}
                      >
                        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                          isToolPathActive(tool.slug)
                            ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
                            : 'border-stone-200 bg-white text-stone-700 group-hover/tool:border-green-600 group-hover/tool:text-green-600 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-300 dark:group-hover/tool:border-green-500 dark:group-hover/tool:text-green-500'
                        }`}>
                          {tool.icon}
                        </div>
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-sm font-semibold normal-case leading-tight tracking-normal text-stone-900 dark:text-stone-100">
                            {toolTitle(tool)}
                          </span>
                          {navTools?.[tool.key]?.sub ? (
                            <span className="mt-0.5 truncate text-xs font-normal normal-case tracking-normal text-stone-500 dark:text-stone-400">
                              {navTools[tool.key]?.sub}
                            </span>
                          ) : null}
                        </div>
                      </Link>
                    ))}
                  </div>
                </Popover>
              )}
            </div>

            {[
              { slug: 'o-nas', href: `/${lang}/o-nas`, label: dict?.about || (lang === 'en' ? 'ABOUT' : 'O NÁS'), active: pathname.includes('/o-nas') },
              { slug: 'kontakt', href: `/${lang}/kontakt`, label: dict?.contact || (lang === 'en' ? 'CONTACT' : 'KONTAKT'), active: pathname.includes('/kontakt') },
            ]
              .filter((item) => isPageEnabled(item.slug) && showInNavbar(item.slug))
              .map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`relative text-xs font-black uppercase tracking-[0.2em] transition-all duration-300 py-2 group whitespace-nowrap ${
                  item.active 
                    ? 'text-green-600' 
                    : 'text-black hover:text-green-600 dark:text-white dark:hover:text-green-500'
                }`}
              >
                {item.label}
                <span className={`absolute bottom-0 left-0 w-full h-0.5 bg-green-600 transition-all duration-300 transform origin-left ${
                  item.active ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-100'
                }`} />
              </Link>
            ))}
          </div>

          {/* ACTION BUTTONS */}
            <div className="hidden md:flex items-center gap-2">

            {/* PŘEPÍNAČ JAZYKA */}
            <div className={utilityGroupClass}>
              <Link 
                href={getTransliteratedPath('cs')}
                className={`rounded-lg px-2.5 py-1.5 text-[10px] font-black transition-all ${lang === 'cs' ? 'bg-green-600 text-white dark:bg-green-500 dark:text-black' : 'text-black hover:text-green-600 dark:text-white dark:hover:text-green-500'}`}
              >
                CZ
              </Link>
              <Link 
                href={getTransliteratedPath('en')}
                className={`rounded-lg px-2.5 py-1.5 text-[10px] font-black transition-all ${lang === 'en' ? 'bg-green-600 text-white dark:bg-green-500 dark:text-black' : 'text-black hover:text-green-600 dark:text-white dark:hover:text-green-500'}`}
              >
                EN
              </Link>
            </div>

            <ThemeToggleButton className={utilityButtonClass} />

            {isPageEnabled('prihlaska') && (
              <Link 
                href={`/${lang}/prihlaska`} 
                className="inline-flex h-11 items-center justify-center whitespace-nowrap rounded-2xl border-2 border-green-600 bg-green-600 px-5 text-[11px] font-black uppercase tracking-[0.12em] text-white transition-all hover:border-green-500 hover:bg-green-500"
              >
                {lang === 'cs' ? 'Přidej se' : 'Join us'}
              </Link>
            )}
          </div>

          {/* MOBILNÍ HAMBURGER */}
          <div className="md:hidden flex items-center gap-3">
            <SearchTriggerButton compact className={`${utilityButtonClass} p-2`} />
            <ThemeToggleButton className={utilityButtonClass} testId="accessibility-theme-toggle-mobile" />
            <div className={utilityGroupClass}>
              <Link href={getTransliteratedPath('cs')} className={`px-2 py-1 rounded-lg text-[9px] font-black transition focus:ring-2 focus:ring-green-500 focus:outline-none ${lang === 'cs' ? 'bg-green-600 text-white dark:bg-green-500 dark:text-black' : 'text-black hover:text-green-600 dark:text-white dark:hover:text-green-500'}`}>CZ</Link>
              <Link href={getTransliteratedPath('en')} className={`px-2 py-1 rounded-lg text-[9px] font-black transition focus:ring-2 focus:ring-green-500 focus:outline-none ${lang === 'en' ? 'bg-green-600 text-white dark:bg-green-500 dark:text-black' : 'text-black hover:text-green-600 dark:text-white dark:hover:text-green-500'}`}>EN</Link>
            </div>
            
            <button 
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className={`${utilityButtonClass} p-2 focus:ring-2 focus:ring-green-500 focus:outline-none`}
              aria-label={isMenuOpen ? "Zavřít menu" : "Otevřít menu"}
              aria-expanded={isMenuOpen}
            >
              {isMenuOpen ? <X size={24} /> : <Menu size={24} />}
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
          overlayClassName="md:hidden fixed inset-0 z-[9998] flex"
          backdropClassName="absolute inset-0 bg-black/40"
          panelClassName="relative w-full mt-16 h-[calc(100dvh-4rem)] bg-white dark:bg-black border-t-2 border-black dark:border-white animate-in slide-in-from-top-10 duration-500 overflow-y-auto overscroll-contain touch-pan-y"
        >
          <div className="flex flex-col p-5 sm:p-8 space-y-5 text-black dark:text-white pb-[max(2rem,env(safe-area-inset-bottom))]">
            {/* Globální hledání jen přes paletu (Ctrl+K / Cmd+K) */}
            <SearchTriggerButton className="mb-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-black bg-white px-4 font-bold text-black dark:border-white dark:bg-black dark:text-white" />

            <Link href={`/${lang}`} onClick={() => setIsMenuOpen(false)} className={`flex items-center gap-4 text-base font-black uppercase tracking-[0.12em] ${pathname === `/${lang}` ? 'text-green-600 dark:text-green-400' : 'text-black dark:text-white'}`}>
              {dict?.home || (lang === 'en' ? 'Home' : 'Domů')}
            </Link>
            {isPageEnabled('akce') && showInNavbar('akce') && (
              <Link
                href={`/${lang}/akce`}
                onClick={() => setIsMenuOpen(false)}
                className={`flex items-center gap-4 text-base font-black uppercase tracking-[0.12em] ${pathname.includes('/akce') ? 'text-green-600 dark:text-green-400' : 'text-black dark:text-white'}`}
              >
                {dict?.events || (lang === 'en' ? 'Events' : 'Akce')}
              </Link>
            )}
            {isPageEnabled('novinky') && showInNavbar('novinky') && (
              <Link
                href={`/${lang}/novinky`}
                onClick={() => setIsMenuOpen(false)}
                className={`flex items-center gap-4 text-base font-black uppercase tracking-[0.12em] ${pathname.includes('/novinky') ? 'text-green-600 dark:text-green-400' : 'text-black dark:text-white'}`}
              >
                {dict?.news || (lang === 'en' ? 'News' : 'Novinky')}
              </Link>
            )}
            
            <div className="py-4 border-y border-black dark:border-white">
              <p className="text-[10px] font-black uppercase tracking-widest text-stone-600 dark:text-stone-300 mb-6">
                {toolsTitle}
              </p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-6">
                {visibleTools.map((tool) => (
                  <Link 
                    key={tool.href}
                    href={`/${lang}${tool.href}`} 
                    onClick={() => setIsMenuOpen(false)} 
                    className="text-[11px] font-black text-black dark:text-white hover:text-green-600 dark:hover:text-green-400 flex items-center gap-3"
                  >
                    <span className="text-stone-500 dark:text-stone-400">{tool.icon}</span>
                    {toolTitle(tool)}
                  </Link>
                ))}
              </div>
            </div>

            {isPageEnabled('o-nas') && showInNavbar('o-nas') && (
              <Link
                href={`/${lang}/o-nas`}
                onClick={() => setIsMenuOpen(false)}
                className={`flex items-center gap-4 text-base font-black uppercase tracking-[0.12em] ${pathname.includes('/o-nas') ? 'text-green-600 dark:text-green-400' : 'text-black dark:text-white'}`}
              >
                {dict?.about || (lang === 'en' ? 'About' : 'O nás')}
              </Link>
            )}
            {isPageEnabled('kontakt') && showInNavbar('kontakt') && (
              <Link
                href={`/${lang}/kontakt`}
                onClick={() => setIsMenuOpen(false)}
                className={`flex items-center gap-4 text-base font-black uppercase tracking-[0.12em] ${pathname.includes('/kontakt') ? 'text-green-600 dark:text-green-400' : 'text-black dark:text-white'}`}
              >
                {dict?.contact || (lang === 'en' ? 'Contact' : 'Kontakt')}
              </Link>
            )}

            {isPageEnabled('prihlaska') && (
              <Link 
                href={`/${lang}/prihlaska`} 
                onClick={() => setIsMenuOpen(false)}
                className="bg-green-600 text-white px-6 py-5 rounded-2xl font-black text-center mt-6 border-2 border-green-600 hover:border-green-500"
              >
                {lang === 'cs' ? 'Přidej se k nám' : 'Join us'}
              </Link>
            )}
          </div>
        </Drawer>
      )}
    </nav>
  );
}
