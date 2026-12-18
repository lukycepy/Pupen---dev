'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, type LucideIcon } from 'lucide-react';

export type SidebarItem = {
  key: string;
  label: string;
  icon: LucideIcon;
  /** Odkaz (serverové sekce, jiné stránky), nebo… */
  href?: string;
  /** …přepnutí záložky na klientu. */
  onSelect?: () => void;
};
export type SidebarGroup = { title: string; items: SidebarItem[] };

/**
 * Pracovní layout Adminu a Členského portálu (podle v2): levý postranní panel se skupinami sekcí
 * a kompaktní hlavička sekce místo velkého hero boxu. Na mobilu se panel sbalí do výběru sekce (<select>).
 * Barvy a rámečky drží design Pupenu (2px černobílé rámečky, zelená pro aktivní položku, Light/Dark).
 */
export default function SidebarLayout({
  navLabel,
  mobileLabel,
  groups,
  collapsible,
  active,
  brand,
  eyebrow,
  title,
  subtitle,
  actions,
  footer,
  children,
}: {
  navLabel: string;
  mobileLabel: string;
  groups: SidebarGroup[];
  /** Skupiny v bočním menu se dají sbalit; otevřená je ta s aktivní položkou. */
  collapsible?: boolean;
  active: string;
  /** Hlavička panelu (např. uživatel). */
  brand?: React.ReactNode;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  /** Spodek panelu (odkazy mimo sekce). */
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const selectId = React.useId();
  const all = groups.flatMap((g) => g.items);

  const choose = (key: string) => {
    const item = all.find((i) => i.key === key);
    if (!item) return;
    if (item.onSelect) item.onSelect();
    else if (item.href) router.push(item.href);
  };

  const itemClass = (on: boolean) =>
    `group flex w-full items-center gap-3 rounded-xl border-2 px-3 py-1.5 text-left text-sm font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 ${
      on
        ? 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black'
        : 'border-transparent text-stone-700 hover:border-black hover:text-black dark:text-stone-300 dark:hover:border-white dark:hover:text-white'
    }`;

  return (
    <div className="workspace min-h-screen bg-white text-black dark:bg-black dark:text-white">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:py-8">
        <aside className="hidden lg:block">
          <nav aria-label={navLabel} className="sticky top-24 max-h-[calc(100vh-7rem)] space-y-2 overflow-y-auto overscroll-contain rounded-[2rem] border-2 border-black p-3 dark:border-white">
            {brand ? <div className="border-b-2 border-black pb-4 dark:border-white">{brand}</div> : null}
            {groups.map((group) => (
              <details key={group.title} open={!collapsible || group.items.some((i) => i.key === active) || undefined} className="space-y-1">
                <summary className={`list-none px-3 pb-1 text-[10px] font-black uppercase tracking-[0.2em] text-stone-500 dark:text-stone-400 ${collapsible ? 'cursor-pointer select-none hover:text-black dark:hover:text-white' : 'pointer-events-none'}`}>{group.title}</summary>
                <ul className="space-y-1">
                  {group.items.map((item) => {
                    const on = item.key === active;
                    const Icon = item.icon;
                    const inner = (
                      <>
                        <Icon size={18} className={on ? '' : 'text-stone-500 group-hover:text-green-700 dark:text-stone-400 dark:group-hover:text-green-400'} aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {on ? <ChevronRight size={14} className="opacity-70" aria-hidden="true" /> : null}
                      </>
                    );
                    return (
                      <li key={item.key}>
                        {item.onSelect ? (
                          <button type="button" onClick={item.onSelect} aria-current={on ? 'page' : undefined} className={itemClass(on)}>
                            {inner}
                          </button>
                        ) : (
                          <Link href={item.href ?? '#'} aria-current={on ? 'page' : undefined} className={itemClass(on)}>
                            {inner}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </details>
            ))}
            {footer ? <div className="space-y-1 border-t-2 border-black pt-4 dark:border-white">{footer}</div> : null}
          </nav>
        </aside>

        <div className="min-w-0 space-y-6">
          <header className="flex flex-col gap-4 border-b-2 border-black pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-white">
            <div className="min-w-0">
              {eyebrow ? <p className="text-[10px] font-black uppercase tracking-[0.22em] text-green-700 dark:text-green-400">{eyebrow}</p> : null}
              <h1 className="mt-1 truncate text-2xl font-extrabold tracking-tight text-black sm:text-3xl dark:text-white">{title}</h1>
              {subtitle ? <p className="mt-1 text-sm font-medium text-stone-600 dark:text-stone-300">{subtitle}</p> : null}
            </div>
            {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
          </header>

          <div className="lg:hidden">
            <label htmlFor={selectId} className="mb-2 block text-xs font-black uppercase tracking-[0.12em] text-black dark:text-white">
              {mobileLabel}
            </label>
            <select
              id={selectId}
              value={active}
              onChange={(e) => choose(e.target.value)}
              className="w-full rounded-xl border-2 border-black bg-white px-4 py-3 text-sm font-bold text-black outline-none focus:border-green-600 focus:ring-2 focus:ring-green-600/30 dark:border-white dark:bg-black dark:text-white dark:focus:border-green-500"
            >
              {groups.map((group) => (
                <optgroup key={group.title} label={group.title}>
                  {group.items.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          <div id="sekce" className="min-w-0 space-y-6">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
