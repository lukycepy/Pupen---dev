import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSessionUser, logAdminAction, type AuthContext } from '@/lib/auth';
import { formatDate, pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import AdminState from '../../AdminState';
import PrintButton from '../../hlasovani/[sessionId]/zapis/PrintButton';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ lang: string; eventId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.admin.attendance.metaTitle, robots: { index: false, follow: false } };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = { id: string; full_name: string; seats: number; guest_names: string | null; checked_in_at: string | null; status: string };

/**
 * Prezenční listina akce (EVT-027): tisknutelná stránka s řádkem na podpis, PDF vznikne tiskem z prohlížeče
 * (bez externí služby, CUST-005). Obsahuje osobní údaje, proto oprávnění 'edit' k modulu events a zápis do audit logu.
 */
export default async function AttendancePage({ params }: Props) {
  const { lang: rawLang, eventId } = await params;
  const lang = normalizeLocale(rawLang);
  if (!UUID_RE.test(eventId)) notFound();

  let session: AuthContext | null;
  try {
    session = await getSessionUser();
  } catch (error) {
    console.error('[admin/prezencni-listina]', error instanceof Error ? error.message : error);
    return <AdminState kind="error" />;
  }
  if (!session) redirect(`/${lang}/prihlaseni?next=${encodeURIComponent(`/${lang}/admin/prezencni-listina/${eventId}`)}`);
  if (!session.profile.is_active) return <AdminState kind="inactive" />;
  if (effectiveAccess(session.profile, 'events') !== 'edit') return <AdminState kind="forbidden" />;

  let event: { id: string; title_cs: string; title_en: string; starts_at: string; location_name: string } | null = null;
  let rows: Row[] = [];
  try {
    const supabase = getServerSupabase();
    const [ev, regs] = await Promise.all([
      supabase.from('events').select('id, title_cs, title_en, starts_at, location_name').eq('id', eventId).is('deleted_at', null).maybeSingle(),
      supabase
        .from('event_registrations')
        .select('id, full_name, seats, guest_names, checked_in_at, status')
        .eq('event_id', eventId)
        .eq('status', 'confirmed')
        .is('anonymized_at', null)
        .order('full_name', { ascending: true })
        .limit(5000),
    ]);
    if (ev.error) throw ev.error;
    if (regs.error) throw regs.error;
    event = ev.data;
    rows = (regs.data ?? []) as Row[];
  } catch (error) {
    console.error('[admin/prezencni-listina]', error instanceof Error ? error.message : error);
    return <AdminState kind="error" />;
  }
  if (!event) notFound();
  await logAdminAction(session, { action: 'event_registration.attendance_viewed', targetType: 'event', targetId: eventId, details: { rows: rows.length } });

  const dict = await getDictionary(lang);
  const t = dict.admin.attendance;
  const seats = rows.reduce((sum, r) => sum + r.seats, 0);

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 p-6 text-black dark:text-white print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/${lang}/admin`} className="text-xs font-black uppercase tracking-[0.12em] text-green-700 hover:underline dark:text-green-400">
          {t.back}
        </Link>
        <PrintButton label={t.print} />
      </div>
      <header className="space-y-1 border-b-2 border-black pb-4 dark:border-white">
        <h1 className="text-2xl font-extrabold tracking-tight">{t.title}</h1>
        <p className="text-lg font-bold">{pick(event, 'title', lang)}</p>
        <p className="text-sm font-medium">
          {formatDate(event.starts_at, lang, { dateStyle: 'full', timeStyle: 'short' })}
          {event.location_name ? ` · ${event.location_name}` : ''}
        </p>
        <p className="text-sm font-medium">{fmt(t.summary, { people: rows.length, seats })}</p>
      </header>
      {rows.length === 0 ? (
        <p className="text-sm font-medium">{t.empty}</p>
      ) : (
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] dark:border-white">
              <th scope="col" className="w-10 py-2 pr-2">{t.colNo}</th>
              <th scope="col" className="py-2 pr-4">{t.colName}</th>
              <th scope="col" className="w-20 py-2 pr-4">{t.colSeats}</th>
              <th scope="col" className="w-24 py-2 pr-4">{t.colPresent}</th>
              <th scope="col" className="w-56 py-2">{t.colSignature}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className="break-inside-avoid border-b border-stone-400 dark:border-stone-600">
                <td className="py-3 pr-2 tabular-nums">{i + 1}</td>
                <td className="py-3 pr-4 font-bold">
                  {r.full_name}
                  {r.guest_names ? <span className="block text-xs font-medium">+ {r.guest_names}</span> : null}
                </td>
                <td className="py-3 pr-4 tabular-nums">{r.seats}</td>
                <td className="py-3 pr-4">{r.checked_in_at ? t.yes : ''}</td>
                <td className="py-3" />
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
