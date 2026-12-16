'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/app/context/AuthContext';
import type { SiteModule } from '@/lib/content';
import type { Dictionary, Locale } from '@/lib/dictionary-types';

/**
 * Moduly Modulu 2 viditelné pro aktuálního návštěvníka (/api/site/modules). Dokud se nenačtou, je seznam prázdný,
 * takže se odkaz na skrytý modul nikdy neukáže (CUST-001). Klíč query obsahuje uživatele: po přihlášení
 * se objeví i moduly „jen pro členy“.
 */
export type NavLink = { label_cs: string; label_en: string; href: string };

function useSiteModules() {
  const { status, user } = useAuth();
  return useQuery<{ modules: SiteModule[]; links?: NavLink[] }>({
    queryKey: ['site-modules', status === 'authenticated' ? user?.id ?? 'user' : 'anon'],
    queryFn: async () => {
      const res = await fetch('/api/site/modules', { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    enabled: status !== 'loading',
    staleTime: 60_000,
  });
}

export function useVisibleModules() {
  return new Set(useSiteModules().data?.modules ?? []);
}

export function useNavLinks() {
  return useSiteModules().data?.links ?? [];
}

export type NavItem = { key: string; href: string; label: string; primary: boolean };

/** Položky navigace: Domů + viditelné moduly. O spolku a Kontakt bez modulu vedou na sekce homepage. */
export function buildNavItems(lang: Locale, dict: Dictionary['nav'], visible: Set<SiteModule>, links: NavLink[] = []): NavItem[] {
  const items: (NavItem | null)[] = [
    { key: 'home', href: `/${lang}`, label: dict.home, primary: true },
    visible.has('events') ? { key: 'events', href: `/${lang}/akce`, label: dict.events, primary: true } : null,
    visible.has('news') ? { key: 'news', href: `/${lang}/aktuality`, label: dict.news, primary: true } : null,
    visible.has('calendar') ? { key: 'calendar', href: `/${lang}/kalendar`, label: dict.calendar, primary: false } : null,
    { key: 'about', href: visible.has('about') ? `/${lang}/o-spolku` : `/${lang}#o-nas`, label: dict.about, primary: true },
    visible.has('documents') ? { key: 'documents', href: `/${lang}/dokumenty`, label: dict.documents, primary: false } : null,
    visible.has('faq') ? { key: 'faq', href: `/${lang}/faq`, label: dict.faq, primary: false } : null,
    visible.has('trustbox') ? { key: 'trustbox', href: `/${lang}/schranka-duvery`, label: dict.trustbox, primary: false } : null,
    visible.has('partners') ? { key: 'partners', href: `/${lang}/partneri`, label: dict.partners, primary: false } : null,
    visible.has('inventory') ? { key: 'inventory', href: `/${lang}/pujcovna`, label: dict.inventory, primary: false } : null,
    visible.has('finance') ? { key: 'finance', href: `/${lang}/sbirky`, label: dict.finance, primary: false } : null,
    visible.has('shop') ? { key: 'shop', href: `/${lang}/eshop`, label: dict.shop, primary: false } : null,
    visible.has('office') ? { key: 'office', href: `/${lang}/grafika`, label: dict.office, primary: false } : null,
    visible.has('newsletter') ? { key: 'newsletter', href: `/${lang}/newsletter`, label: dict.newsletter, primary: false } : null,
    visible.has('analytics') ? { key: 'analytics', href: `/${lang}/aplikace`, label: dict.app, primary: false } : null,
    visible.has('community') ? { key: 'community', href: `/${lang}/prihlaska`, label: dict.community, primary: false } : null,
    visible.has('integrations') ? { key: 'integrations', href: `/${lang}/stav`, label: dict.integrations, primary: false } : null,
    visible.has('showcase') ? { key: 'showcase', href: `/${lang}/objevuj`, label: dict.showcase, primary: false } : null,
    visible.has('board') ? { key: 'board', href: `/${lang}/nastenka`, label: dict.board, primary: false } : null,
    visible.has('ai') ? { key: 'ai', href: `/${lang}/pomocnik`, label: dict.ai, primary: false } : null,
    visible.has('chat') ? { key: 'chat', href: `/${lang}/chat`, label: dict.chat, primary: false } : null,
    visible.has('polls') ? { key: 'polls', href: `/${lang}/ankety`, label: dict.polls, primary: false } : null,
    visible.has('clubroom') ? { key: 'clubroom', href: `/${lang}/klubovna`, label: dict.clubroom, primary: false } : null,
    { key: 'contact', href: visible.has('contact') ? `/${lang}/kontakt` : `/${lang}#kontakt`, label: dict.contact, primary: true },
  ];
  const custom = links.map((l) => ({ key: `link:${l.href}`, href: l.href, label: (lang === 'en' && l.label_en) || l.label_cs, primary: false }));
  return [...items.filter((i): i is NavItem => i !== null), ...custom];
}

export function isActiveNav(item: NavItem, pathname: string, lang: Locale) {
  if (item.key === 'home') return pathname === `/${lang}`;
  if (item.href.includes('#')) return false;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
