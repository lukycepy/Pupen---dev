import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSessionUser, type AuthContext } from '@/lib/auth';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ADMIN_MODULE_KEYS, effectiveAccess, type AdminModuleKey, type ModuleAccess } from '@/lib/rbac';
import AdminShell from './AdminShell';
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

  const access = Object.fromEntries(ADMIN_MODULE_KEYS.map((key) => [key, effectiveAccess(session.profile, key)])) as Record<
    AdminModuleKey,
    ModuleAccess | null
  >;
  const tabs = ADMIN_MODULE_KEYS.filter((key) => access[key] !== null);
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
