'use client';

import React from 'react';
import Link from 'next/link';
import { CalendarDays, Receipt, ShoppingBag, FileBadge, Send, HeartHandshake, FileText, IdCard, LayoutDashboard, Ticket, UserCog, Users, Vote, Search, Lightbulb } from 'lucide-react';
import SidebarLayout, { type SidebarGroup, type SidebarItem } from '@/app/components/ui/SidebarLayout';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { initials } from '@/lib/format';

import type { MemberSection } from '@/lib/member-sections';

export type { MemberSection };

/**
 * Layout členského portálu (podle v2): postranní navigace sekcí, kompaktní hlavička, na mobilu výběr sekce.
 * Sekce se zobrazují jen tehdy, když na ně má uživatel nárok (člen / viditelný modul voting).
 */
export default function MemberShell({
  active,
  name,
  email,
  isMember,
  votingVisible,
  showDocuments,
  financeVisible,
  shopVisible,
  officeVisible,
  noticesVisible,
  communityVisible,
  calendarVisible = false,
  isStaff,
  minutesVisible = false,
  boardVisible = false,
  suggestionsVisible = false,
  title,
  subtitle,
  children,
}: {
  active: MemberSection;
  name: string;
  email: string;
  isMember: boolean;
  votingVisible: boolean;
  showDocuments: boolean;
  /** Modul Kalendář je pro uživatele čitelný (odkaz na /kalendar). */
  calendarVisible?: boolean;
  /** Modul Finance je viditelný (odkaz na proplácení, jen členové). */
  financeVisible?: boolean;
  /** Modul E-shop je viditelný (odkaz na objednávky). */
  shopVisible?: boolean;
  /** Modul Dokumenty & certifikáty je viditelný. */
  officeVisible?: boolean;
  /** Modul Newsletter & PR je viditelný (interní oznámení). */
  noticesVisible?: boolean;
  communityVisible?: boolean;
  /** Zápisy ze schůzí (modul Nástroje správy je viditelný, jen členové). */
  minutesVisible?: boolean;
  /** Moduly Nástěnka (ztráty a nálezy) a Objevuj (návrhy pro spolek) jsou viditelné. */
  boardVisible?: boolean;
  suggestionsVisible?: boolean;
  isStaff: boolean;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const dict = useDictionary();
  const lang = useLang();
  const t = dict.memberPortal;
  const base = `/${lang}/clen`;
  const link = (key: MemberSection, icon: SidebarItem['icon'], href = key === 'prehled' ? base : `${base}?sekce=${key}`): SidebarItem => ({ key, label: t.sections[key], icon, href });

  const groups: SidebarGroup[] = [
    { title: t.groups.overview, items: [link('prehled', IdCard), link('vstupenky', Ticket)] },
    {
      title: t.groups.association,
      items: [
        votingVisible ? link('hlasovani', Vote, `${base}/hlasovani`) : null,
        showDocuments ? link('dokumenty', FileText) : null,
        isMember && minutesVisible ? link('zapisy', FileText) : null,
        isMember ? link('adresar', Users) : null,
        calendarVisible ? { key: 'kalendar', label: t.sections.kalendar, icon: CalendarDays, href: `/${lang}/kalendar` } : null,
        isMember && financeVisible ? { key: 'proplaceni', label: dict.claimsPage.title, icon: Receipt, href: `${base}/proplaceni` } : null,
        communityVisible ? { key: 'community', label: dict.communityPage.title, icon: HeartHandshake, href: `${base}/spolek` } : null,
        noticesVisible ? { key: 'notices', label: dict.nav.notices, icon: Send, href: `${base}/oznameni` } : null,
        officeVisible ? { key: 'office', label: dict.nav.office, icon: FileBadge, href: `${base}/potvrzeni` } : null,
        boardVisible ? { key: 'lostfound', label: t.lostFound, icon: Search, href: `/${lang}/nastenka` } : null,
        suggestionsVisible ? { key: 'suggestions', label: t.suggestions, icon: Lightbulb, href: `/${lang}/napady` } : null,
        shopVisible ? { key: 'eshop', label: dict.nav.shop, icon: ShoppingBag, href: `/${lang}/eshop` } : null,
      ].filter((i): i is SidebarItem => i !== null),
    },
    { title: t.groups.account, items: [link('profil', UserCog)] },
  ].filter((g) => g.items.length > 0);

  return (
    <SidebarLayout
      navLabel={t.sectionsLabel}
      mobileLabel={t.mobileLabel}
      groups={groups}
      active={active}
      brand={
        <div className="flex items-center gap-3 px-1">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-green-600 text-[11px] font-black text-white dark:bg-green-500 dark:text-black" aria-hidden="true">
            {initials(name, email)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold text-black dark:text-white">{name}</p>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-green-700 dark:text-green-400">{isMember ? t.card.valid : t.pendingShort}</p>
          </div>
        </div>
      }
      footer={
        isStaff ? (
          <Link
            href={`/${lang}/admin`}
            className="flex items-center gap-3 rounded-xl border-2 border-transparent px-3 py-2.5 text-sm font-bold text-stone-700 transition hover:border-black hover:text-black focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:text-stone-300 dark:hover:border-white dark:hover:text-white"
          >
            <LayoutDashboard size={18} aria-hidden="true" />
            {dict.nav.adminLong}
          </Link>
        ) : undefined
      }
      eyebrow={t.badge}
      title={title}
      subtitle={subtitle}
    >
      {children}
    </SidebarLayout>
  );
}
