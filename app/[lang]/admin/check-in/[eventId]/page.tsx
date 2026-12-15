import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getSessionUser, type AuthContext } from '@/lib/auth';
import { pick } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { effectiveAccess } from '@/lib/rbac';
import { normalizeCustomFields } from '@/lib/registrations';
import { getServerSupabase } from '@/lib/supabase-server';
import AdminState from '../../AdminState';
import CheckInScanner from './CheckInScanner';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ lang: string; eventId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.admin.checkIn.metaTitle, robots: { index: false, follow: false } };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Mobilní check-in čtečka (EVT-011/013/014). Přístup jen s oprávněním k modulu events (čtení zobrazí
 * počítadlo a seznam, odbavovat smí 'edit'). Data i zápis jdou přes /api/admin/events/[id]/check-in.
 */
export default async function CheckInPage({ params }: Props) {
  const { lang: rawLang, eventId } = await params;
  const lang = normalizeLocale(rawLang);
  if (!UUID_RE.test(eventId)) notFound();

  let session: AuthContext | null;
  try {
    session = await getSessionUser();
  } catch (error) {
    console.error('[admin/check-in] Ověření session selhalo:', error instanceof Error ? error.message : error);
    return <AdminState kind="error" />;
  }
  if (!session) redirect(`/${lang}/prihlaseni?next=${encodeURIComponent(`/${lang}/admin/check-in/${eventId}`)}`);
  if (!session.profile.is_active) return <AdminState kind="inactive" />;
  const access = effectiveAccess(session.profile, 'events');
  if (!access) return <AdminState kind="forbidden" />;

  // Service role až po ověření oprávnění (pravidlo 7).
  let event: { id: string; title_cs: string; title_en: string; starts_at: string; custom_fields: unknown } | null = null;
  try {
    const { data, error } = await getServerSupabase().from('events').select('id, title_cs, title_en, starts_at, custom_fields').eq('id', eventId).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    event = data;
  } catch (error) {
    console.error('[admin/check-in]', error instanceof Error ? error.message : error);
    return <AdminState kind="error" />;
  }
  if (!event) notFound();

  return (
    <CheckInScanner
      eventId={event.id}
      title={pick(event, 'title', lang)}
      startsAt={event.starts_at}
      customFields={normalizeCustomFields(event.custom_fields)}
      canEdit={access === 'edit'}
    />
  );
}
