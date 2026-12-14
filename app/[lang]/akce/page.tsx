import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarDays, LayoutGrid, Table2 } from 'lucide-react';
import EventCard, { EventStatusBadge, eventWhen } from '@/app/components/content/EventCard';
import PageIntro, { EmptyBox, PageShell, activePillClass, pillClass } from '@/app/components/content/PageIntro';
import { EVENT_TYPES, pick, type EventType } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { listEvents } from '@/lib/public-content';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).eventsPage;
  return { title: t.metaTitle, description: t.metaDescription, alternates: { canonical: `/${lang}/akce` } };
}

type Search = { archiv?: string | string[]; zobrazeni?: string | string[]; typ?: string | string[] };

/**
 * Výpis akcí (EVT-052, WEB-024): karty nebo kompaktní tabulka, nadcházející nebo archiv proběhlých, filtr typu.
 * Přepínače jsou obyčejné odkazy (funguje bez JavaScriptu, stav je v URL, aria-current pro čtečky).
 */
export default async function EventsPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<Search> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('events', lang, `/${lang}/akce`);
  const dict = await getDictionary(lang);
  const t = dict.eventsPage;
  const sp = await searchParams;
  const archive = sp.archiv === '1';
  const table = sp.zobrazeni === 'tabulka';
  const type = EVENT_TYPES.includes(sp.typ as EventType) ? (sp.typ as EventType) : undefined;

  const all = await listEvents({ scope: archive ? 'past' : 'upcoming' });
  const events = type ? all.filter((e) => e.event_type === type) : all;
  // Připnuté nahoře (WEB-047), jinak chronologicky (archiv od nejnovějších).
  const sorted = [...events].sort((a, b) => Number(b.is_featured) - Number(a.is_featured));
  const typesPresent = EVENT_TYPES.filter((et) => all.some((e) => e.event_type === et));

  const href = (next: Partial<{ archiv: boolean; tabulka: boolean; typ: EventType | undefined }>) => {
    const state = { archiv: archive, tabulka: table, typ: type, ...next };
    const q = new URLSearchParams();
    if (state.archiv) q.set('archiv', '1');
    if (state.tabulka) q.set('zobrazeni', 'tabulka');
    if (state.typ) q.set('typ', state.typ);
    const s = q.toString();
    return `/${lang}/akce${s ? `?${s}` : ''}`;
  };

  return (
    <PageShell>
      <PageIntro icon={CalendarDays} badge={t.badge} title={t.title} subtitle={t.subtitle} />

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label={t.scopeLabel} className="flex flex-wrap gap-2">
          <Link href={href({ archiv: false, typ: undefined })} aria-current={!archive ? 'page' : undefined} className={!archive ? activePillClass : pillClass}>
            {t.upcoming}
          </Link>
          <Link href={href({ archiv: true, typ: undefined })} aria-current={archive ? 'page' : undefined} className={archive ? activePillClass : pillClass}>
            {t.archive}
          </Link>
        </nav>
        <nav aria-label={t.viewLabel} className="flex flex-wrap gap-2">
          <Link href={href({ tabulka: false })} aria-current={!table ? 'page' : undefined} className={!table ? activePillClass : pillClass}>
            <LayoutGrid size={12} aria-hidden="true" />
            {t.viewCards}
          </Link>
          <Link href={href({ tabulka: true })} aria-current={table ? 'page' : undefined} className={table ? activePillClass : pillClass}>
            <Table2 size={12} aria-hidden="true" />
            {t.viewTable}
          </Link>
        </nav>
      </div>

      {typesPresent.length > 1 ? (
        <nav aria-label={t.typeLabel} className="flex flex-wrap gap-2">
          <Link href={href({ typ: undefined })} aria-current={!type ? 'page' : undefined} className={!type ? activePillClass : pillClass}>
            {t.allTypes}
          </Link>
          {typesPresent.map((et) => (
            <Link key={et} href={href({ typ: et })} aria-current={type === et ? 'page' : undefined} className={type === et ? activePillClass : pillClass}>
              {dict.taxonomy.eventTypes[et]}
            </Link>
          ))}
        </nav>
      ) : null}

      {sorted.length === 0 ? (
        <EmptyBox icon={CalendarDays} text={type ? t.emptyFiltered : archive ? t.emptyArchive : t.empty} />
      ) : table ? (
        <div className="overflow-x-auto rounded-[2rem] border-2 border-black dark:border-white">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">{archive ? t.archive : t.upcoming}</caption>
            <thead>
              <tr className="border-b-2 border-black text-[11px] font-black uppercase tracking-[0.12em] text-stone-700 dark:border-white dark:text-stone-300">
                <th scope="col" className="px-5 py-3">{t.colDate}</th>
                <th scope="col" className="px-5 py-3">{t.colTitle}</th>
                <th scope="col" className="px-5 py-3">{t.colType}</th>
                <th scope="col" className="px-5 py-3">{t.colPlace}</th>
                <th scope="col" className="px-5 py-3">{t.colCapacity}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((e) => (
                <tr key={e.id} className="border-b border-stone-200 last:border-0 dark:border-stone-800">
                  <td className="whitespace-nowrap px-5 py-3 font-medium text-stone-700 dark:text-stone-300">
                    <time dateTime={e.starts_at}>{eventWhen(e, lang)}</time>
                  </td>
                  <td className="px-5 py-3">
                    <Link href={`/${lang}/akce/${e.slug}`} className={`font-bold text-black hover:text-green-700 hover:underline dark:text-white dark:hover:text-green-400 ${e.status === 'cancelled' ? 'line-through' : ''}`}>
                      {pick(e, 'title', lang)}
                    </Link>
                    <span className="ml-2 text-[11px] font-black uppercase tracking-[0.12em]">
                      <EventStatusBadge event={e} dict={dict} />
                    </span>
                  </td>
                  <td className="px-5 py-3 text-stone-700 dark:text-stone-300">{dict.taxonomy.eventTypes[e.event_type]}</td>
                  <td className="px-5 py-3 text-stone-700 dark:text-stone-300">{e.location_name || e.location_address}</td>
                  <td className="px-5 py-3 tabular-nums text-stone-700 dark:text-stone-300">{e.capacity ?? t.noCapacity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {sorted.map((e) => (
            <EventCard key={e.id} event={e} lang={lang} dict={dict} />
          ))}
        </div>
      )}
    </PageShell>
  );
}
