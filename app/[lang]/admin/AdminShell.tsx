'use client';

import React, { useState } from 'react';
import SidebarLayout, { type SidebarGroup, type SidebarItem } from '@/app/components/ui/SidebarLayout';
import { CalendarDays, CalendarRange, KanbanSquare, BarChart3, Handshake, Package, Wallet, ShoppingBag, FileBadge, Send, Activity, Workflow, HeartHandshake, Plug, Wrench, Images, StickyNote, Sparkles, FolderOpen, Lock, LayoutDashboard, Newspaper, Settings, ShieldCheck, Users, Vote } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { fmt } from '@/lib/format';
import type { AdminTabKey } from '@/lib/admin-tabs';
import type { ModuleAccess, Role } from '@/lib/rbac';
import CommandPalette from './CommandPalette';
import dynamic from 'next/dynamic';
import AdminExtras from '@/app/components/admin-tools/AdminExtras';
import DashboardTab from './tabs/DashboardTab';

// Záložky se stahují až při otevření.
const CalendarTab = dynamic(() => import('./tabs/CalendarTab'));
const ContentTab = dynamic(() => import('./tabs/ContentTab'));
const EventsTab = dynamic(() => import('./tabs/EventsTab'));
const MembersTab = dynamic(() => import('./tabs/MembersTab'));
const NewsTab = dynamic(() => import('./tabs/NewsTab'));
const UsersTab = dynamic(() => import('./tabs/UsersTab'));
const SettingsTab = dynamic(() => import('./tabs/SettingsTab'));
const PrTab = dynamic(() => import('./tabs/PrTab'));
const OfficeTab = dynamic(() => import('./tabs/OfficeTab'));
const ShopTab = dynamic(() => import('./tabs/ShopTab'));
const FinanceTab = dynamic(() => import('./tabs/FinanceTab'));
const InventoryTab = dynamic(() => import('./tabs/InventoryTab'));
const PartnersTab = dynamic(() => import('./tabs/PartnersTab'));
const PollsTab = dynamic(() => import('./tabs/PollsTab'));
const TasksTab = dynamic(() => import('./tabs/TasksTab'));
const TrustboxTab = dynamic(() => import('./tabs/TrustboxTab'));
const CalendarHeatmap = dynamic(() => import('./tabs/CalendarHeatmap'));
const AiTab = dynamic(() => import('./tabs/AiTab'));
const BoardTab = dynamic(() => import('./tabs/BoardTab'));
const ShowcaseTab = dynamic(() => import('./tabs/ShowcaseTab'));
const ToolsTab = dynamic(() => import('./tabs/ToolsTab'));
const IntegrationsTab = dynamic(() => import('./tabs/IntegrationsTab'));
const CommunityTab = dynamic(() => import('./tabs/CommunityTab'));
const AutomationTab = dynamic(() => import('./tabs/AutomationTab'));
const AnalyticsTab = dynamic(() => import('./tabs/AnalyticsTab'));

export type AdminViewer = { id: string; name: string; role: Role };

export type { AdminTabKey };
/** Efektivní oprávnění podle klíče modulu (dashboard, users, settings, news, events, documents, faq…). */
export type AdminAccess = Record<string, ModuleAccess | null>;

const ICONS: Record<AdminTabKey, typeof Users> = {
  dashboard: LayoutDashboard,
  news: Newspaper,
  events: CalendarDays,
  calendar: CalendarRange,
  content: FolderOpen,
  members: Vote,
  trustbox: Lock,
  tasks: KanbanSquare,
  polls: BarChart3,
  partners: Handshake,
  inventory: Package,
  finance: Wallet,
  shop: ShoppingBag,
  office: FileBadge,
  newsletter: Send,
  analytics: Activity,
  automation: Workflow,
  community: HeartHandshake,
  integrations: Plug,
  admintools: Wrench,
  showcase: Images,
  board: StickyNote,
  ai: Sparkles,
  users: Users,
  settings: Settings,
};

export default function AdminShell({
  tabs,
  access,
  initialTab,
  viewer,
  trustbox,
}: {
  tabs: AdminTabKey[];
  access: AdminAccess;
  initialTab: AdminTabKey;
  viewer: AdminViewer;
  trustbox: { isHandler: boolean; isSuperadmin: boolean };
}) {
  const t = useDictionary().admin;
  const [active, setActive] = useState<AdminTabKey>(initialTab);

  const select = (key: AdminTabKey) => {
    setActive(key);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', key);
    window.history.replaceState(window.history.state, '', url.toString());
  };

  const item = (key: AdminTabKey): SidebarItem | null =>
    tabs.includes(key) ? { key, label: t.tabs[key], icon: ICONS[key], onSelect: () => select(key) } : null;
  const groups: SidebarGroup[] = (
    [
      { title: t.groups.overview, keys: ['dashboard'] },
      { title: t.groups.content, keys: ['news', 'events', 'calendar', 'polls', 'content', 'showcase', 'board'] },
      { title: t.groups.people, keys: ['members', 'community', 'users', 'tasks', 'trustbox'] },
      { title: t.groups.money, keys: ['finance', 'shop', 'inventory', 'partners', 'office'] },
      { title: t.groups.comms, keys: ['newsletter', 'admintools'] },
      { title: t.groups.system, keys: ['analytics', 'automation', 'integrations', 'ai', 'settings'] },
    ] as { title: string; keys: AdminTabKey[] }[]
  )
    .map((g) => ({ title: g.title, items: g.keys.map(item).filter((i): i is SidebarItem => i !== null) }))
    .filter((g) => g.items.length > 0);

  return (
    <SidebarLayout
      navLabel={t.tabsLabel}
      mobileLabel={t.sectionLabel}
      groups={groups}
      collapsible
      active={active}
      brand={
        <div className="flex items-center gap-3 px-1">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-green-600 text-white dark:bg-green-500 dark:text-black">
            <ShieldCheck size={18} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-green-700 dark:text-green-400">{t.badge}</p>
            <p className="truncate text-sm font-extrabold text-black dark:text-white">{viewer.name}</p>
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{t.roles[viewer.role]}</p>
          </div>
        </div>
      }
      eyebrow={t.title}
      title={t.tabs[active]}
      subtitle={fmt(t.signedInAs, { name: viewer.name, role: t.roles[viewer.role] })}
    >
      <CommandPalette onTab={(tab) => { if ((tabs as readonly string[]).includes(tab)) select(tab as (typeof tabs)[number]); }} items={tabs.map((key) => ({ key, label: t.tabs[key], onSelect: () => select(key) }))} />
      <section aria-label={t.tabs[active]} className="focus:outline-none">
        <AdminExtras page={active} />
        {active === 'dashboard' ? <DashboardTab /> : null}
        {active === 'users' ? <UsersTab viewer={viewer} canEdit={access.users === 'edit'} membersAccess={access.members ?? null} /> : null}
        {active === 'settings' ? <SettingsTab canEdit={access.settings === 'edit'} /> : null}
        {active === 'news' ? <NewsTab /> : null}
        {active === 'events' ? <EventsTab /> : null}
        {active === 'calendar' ? <CalendarTab canEdit={access.calendar === 'edit'} /> : null}
        {active === 'calendar' ? <CalendarHeatmap /> : null}
        {active === 'content' ? <ContentTab access={access} /> : null}
        {active === 'inventory' ? <InventoryTab canEdit={access.inventory === 'edit'} /> : null}
        {active === 'finance' ? <FinanceTab /> : null}
        {active === 'ai' ? <AiTab canEdit={access.ai === 'edit'} /> : null}
        {active === 'board' ? <BoardTab canEdit={access.board === 'edit'} /> : null}
        {active === 'showcase' ? <ShowcaseTab canEdit={access.showcase === 'edit'} /> : null}
        {active === 'admintools' ? <ToolsTab canEdit={access.admintools === 'edit'} /> : null}
        {active === 'integrations' ? <IntegrationsTab canEdit={access.integrations === 'edit'} /> : null}
        {active === 'community' ? <CommunityTab canEdit={access.community === 'edit'} /> : null}
        {active === 'automation' ? <AutomationTab canEdit={access.automation === 'edit'} /> : null}
        {active === 'analytics' ? <AnalyticsTab canEdit={access.analytics === 'edit'} /> : null}
        {active === 'newsletter' ? <PrTab canEdit={access.newsletter === 'edit'} /> : null}
        {active === 'office' ? <OfficeTab canEdit={access.office === 'edit'} /> : null}
        {active === 'shop' ? <ShopTab canEdit={access.shop === 'edit'} /> : null}
        {active === 'partners' ? <PartnersTab canEdit={access.partners === 'edit'} /> : null}
        {active === 'polls' ? <PollsTab canEdit={access.polls === 'edit'} canEditCalendar={access.calendar === 'edit'} /> : null}
        {active === 'tasks' ? <TasksTab canEdit={access.tasks === 'edit'} /> : null}
        {active === 'trustbox' ? <TrustboxTab isHandler={trustbox.isHandler} isSuperadmin={trustbox.isSuperadmin} canEdit={access.trustbox === 'edit'} /> : null}
        {active === 'members' ? <MembersTab access={access} /> : null}
      </section>
      <p className="mt-8 text-[11px] font-medium text-stone-500 dark:text-stone-400">{fmt(t.buildInfo, { commit: process.env.NEXT_PUBLIC_BUILD_COMMIT ?? '?', time: (process.env.NEXT_PUBLIC_BUILD_TIME ?? '').slice(0, 16).replace('T', ' ') })}</p>
    </SidebarLayout>
  );
}
