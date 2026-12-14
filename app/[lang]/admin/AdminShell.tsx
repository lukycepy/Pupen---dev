'use client';

import React, { useState } from 'react';
import { CalendarDays, FolderOpen, LayoutDashboard, Newspaper, Settings, ShieldCheck, Users } from 'lucide-react';
import { useDictionary } from '@/app/context/DictionaryContext';
import { fmt } from '@/lib/format';
import type { ModuleAccess, Role } from '@/lib/rbac';
import ContentTab from './tabs/ContentTab';
import DashboardTab from './tabs/DashboardTab';
import EventsTab from './tabs/EventsTab';
import NewsTab from './tabs/NewsTab';
import UsersTab from './tabs/UsersTab';
import SettingsTab from './tabs/SettingsTab';

export type AdminViewer = { id: string; name: string; role: Role };

/** Záložky administrace v pořadí zobrazení. Viditelnost určují modulová oprávnění (page.tsx). */
export const ADMIN_TABS = ['dashboard', 'news', 'events', 'content', 'users', 'settings'] as const;
export type AdminTabKey = (typeof ADMIN_TABS)[number];
/** Efektivní oprávnění podle klíče modulu (dashboard, users, settings, news, events, documents, faq…). */
export type AdminAccess = Record<string, ModuleAccess | null>;

const ICONS: Record<AdminTabKey, typeof Users> = {
  dashboard: LayoutDashboard,
  news: Newspaper,
  events: CalendarDays,
  content: FolderOpen,
  users: Users,
  settings: Settings,
};

export default function AdminShell({
  tabs,
  access,
  initialTab,
  viewer,
}: {
  tabs: AdminTabKey[];
  access: AdminAccess;
  initialTab: AdminTabKey;
  viewer: AdminViewer;
}) {
  const t = useDictionary().admin;
  const [active, setActive] = useState<AdminTabKey>(initialTab);

  const select = (key: AdminTabKey) => {
    setActive(key);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', key);
    window.history.replaceState(window.history.state, '', url.toString());
  };

  const onTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const nextIndex = (index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    select(tabs[nextIndex]);
    document.getElementById(`admin-tab-${tabs[nextIndex]}`)?.focus();
  };

  return (
    <div className="min-h-screen bg-white px-4 py-10 text-black sm:px-6 sm:py-14 dark:bg-black dark:text-white">
      <div className="mx-auto max-w-7xl space-y-8">
        <header className="rounded-[2.5rem] border-2 border-black bg-white p-7 sm:p-10 dark:border-white dark:bg-black">
          <div className="mb-3 flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-green-600 text-white dark:bg-green-500 dark:text-black">
              <ShieldCheck size={18} aria-hidden="true" />
            </span>
            <span className="text-xs font-bold uppercase tracking-widest text-green-600 dark:text-green-400">{t.badge}</span>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">{t.title}</h1>
          <p className="mt-3 text-sm font-medium text-stone-600 dark:text-stone-300">{t.subtitle}</p>
          <p className="mt-2 text-xs font-bold text-stone-500 dark:text-stone-400">
            {fmt(t.signedInAs, { name: viewer.name, role: t.roles[viewer.role] })}
          </p>
        </header>

        <div role="tablist" aria-label={t.tabsLabel} className="flex flex-wrap gap-2">
          {tabs.map((key, index) => {
            const Icon = ICONS[key];
            const selected = key === active;
            return (
              <button
                key={key}
                id={`admin-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`admin-panel-${key}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => select(key)}
                onKeyDown={(e) => onTabKeyDown(e, index)}
                className={`inline-flex items-center gap-2 rounded-2xl border-2 px-5 py-3 text-xs font-black uppercase tracking-[0.12em] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
                  selected
                    ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
                    : 'border-black bg-white text-black hover:border-green-600 hover:text-green-600 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:text-green-400'
                }`}
              >
                <Icon size={16} aria-hidden="true" />
                {t.tabs[key]}
              </button>
            );
          })}
        </div>

        <section id={`admin-panel-${active}`} role="tabpanel" aria-labelledby={`admin-tab-${active}`} tabIndex={0} className="focus:outline-none">
          {active === 'dashboard' ? <DashboardTab /> : null}
          {active === 'users' ? <UsersTab viewer={viewer} canEdit={access.users === 'edit'} /> : null}
          {active === 'settings' ? <SettingsTab canEdit={access.settings === 'edit'} /> : null}
          {active === 'news' ? <NewsTab /> : null}
          {active === 'events' ? <EventsTab /> : null}
          {active === 'content' ? <ContentTab access={access} /> : null}
        </section>
      </div>
    </div>
  );
}
