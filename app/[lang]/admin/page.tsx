import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSessionUser, type AuthContext } from '@/lib/auth';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { CONTENT_TAB_MODULES } from '@/lib/content';
import { MEMBER_MODULES } from '@/lib/members';
import { ADMIN_MODULE_KEYS, effectiveAccess } from '@/lib/rbac';
import { ADMIN_TABS, type AdminTabKey } from '@/lib/admin-tabs';
import AdminShell, { type AdminAccess } from './AdminShell';
import AdminState from './AdminState';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.admin.metaTitle, robots: { index: false, follow: false } };
}

/**
 * Admin Shell. Přístup hlídá server (cookie session + modulová oprávnění), data pak tahají záložky
 * z /api/admin/* (každý endpoint volá requireModulePermission). Záložka se zobrazí jen s oprávněním 'view'.
 */
export default async function AdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  const { tab } = await searchParams;

  let session: AuthContext | null;
  try {
    session = await getSessionUser();
  } catch (error) {
    console.error('[admin] Ověření session selhalo:', error instanceof Error ? error.message : error);
    return <AdminState kind="error" />;
  }

  if (!session) redirect(`/${lang}/prihlaseni?next=${encodeURIComponent(`/${lang}/admin`)}`);
  if (!session.profile.is_active) return <AdminState kind="inactive" />;

  // Oprávnění ke všem klíčům, které záložky používají (Admin Shell + moduly Modulu 2 a 4 + Kalendář).
  const keys = [...ADMIN_MODULE_KEYS, 'news', 'events', 'calendar', ...CONTENT_TAB_MODULES, ...MEMBER_MODULES];
  const access = Object.fromEntries(keys.map((key) => [key, effectiveAccess(session.profile, key)])) as AdminAccess;
  const visible: Record<AdminTabKey, boolean> = {
    dashboard: access.dashboard !== null,
    users: access.users !== null,
    settings: access.settings !== null,
    news: access.news !== null,
    events: access.events !== null,
    calendar: access.calendar !== null,
    // Obsah & zprávy: kterýkoli modul obsahu, nebo nastavení (urgentní banner).
    content: CONTENT_TAB_MODULES.some((key) => access[key] !== null) || access.settings !== null,
    // Členové & hlasování (Modul 4): interní dokumenty (members) nebo schůze a hlasování (voting).
    members: MEMBER_MODULES.some((key) => access[key] !== null),
  };
  const tabs = ADMIN_TABS.filter((key) => visible[key]);
  if (!tabs.length) return <AdminState kind="forbidden" />;

  const requested = typeof tab === 'string' ? tab : undefined;
  const initialTab = tabs.find((t) => t === requested) ?? tabs[0];

  return (
    <AdminShell
      tabs={tabs}
      access={access}
      initialTab={initialTab}
      viewer={{
        id: session.user.id,
        name: session.profile.full_name || session.profile.username || session.profile.email || '',
        role: session.profile.role,
      }}
    />
  );
}
