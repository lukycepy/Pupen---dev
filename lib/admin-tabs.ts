/**
 * Záložky administrace v pořadí zobrazení. Viditelnost určují modulová oprávnění (admin/page.tsx).
 * Záměrně mimo `AdminShell.tsx`: ten je 'use client' a serverová komponenta by z něj místo pole
 * dostala jen klientskou referenci (`ADMIN_TABS.filter is not a function`).
 */
export const ADMIN_TABS = ['dashboard', 'news', 'events', 'calendar', 'tasks', 'polls', 'content', 'members', 'partners', 'inventory', 'finance', 'shop', 'office', 'newsletter', 'analytics', 'automation', 'community', 'integrations', 'admintools', 'showcase', 'board', 'ai', 'trustbox', 'users', 'settings'] as const;
export type AdminTabKey = (typeof ADMIN_TABS)[number];
