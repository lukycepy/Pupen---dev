import type { Metadata } from 'next';
import { ExternalLink, Mail, MapPin, MessageSquare } from 'lucide-react';
import PageIntro, { PageShell } from '@/app/components/content/PageIntro';
import { buildMapLinks, pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getContent } from '@/lib/public-content';
import ContactForm from './ContactForm';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).contactPage;
  return { title: t.metaTitle, description: t.metaDescription, alternates: { canonical: `/${lang}/kontakt` } };
}

/** Sídlo spolku pro mapovou kartu. Odkazy vedou na hledání adresy, žádný iframe ani tracking (CUST-002). */
const SEAT_ADDRESS = 'Kamýcká 129, 165 00 Praha-Suchdol';

/** Kontakt (WEB-026, WEB-027, WEB-050): rozcestník „Řešíš X? Napiš Y“, formulář se směrováním podle tématu, sídlo. */
export default async function ContactPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('contact', lang, `/${lang}/kontakt`);
  const dict = await getDictionary(lang);
  const t = dict.contactPage;
  const contacts = (await getContent('contacts'))?.items ?? [];
  const maps = buildMapLinks({ map_links: {}, location_name: 'ČZU FAPPZ', location_address: SEAT_ADDRESS });
  const linkButton =
    'inline-flex items-center gap-2 rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-black uppercase tracking-[0.1em] text-black transition hover:border-green-600 hover:bg-green-600 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black';

  return (
    <PageShell>
      <PageIntro icon={MessageSquare} badge={t.badge} title={t.title} subtitle={t.subtitle} />

      {contacts.length ? (
        <section aria-labelledby="agenda" className="space-y-4">
          <div>
            <h2 id="agenda" className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
              {t.agendaTitle}
            </h2>
            <p className="mt-1 text-sm font-medium text-stone-700 dark:text-stone-300">{t.agendaHint}</p>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {contacts.map((c) => (
              <li key={c.id} className="rounded-[2rem] border-2 border-black p-6 dark:border-white">
                <p className="font-extrabold text-black dark:text-white">{fmt(t.agendaItem, { topic: pick(c, 'topic', lang) })}</p>
                {c.name ? <p className="mt-1 text-sm font-medium text-stone-700 dark:text-stone-300">{fmt(t.writeTo, { name: c.name })}</p> : null}
                <a href={`mailto:${c.email}`} className="mt-3 inline-flex items-center gap-2 break-all text-sm font-bold text-green-700 underline-offset-4 hover:underline dark:text-green-400">
                  <Mail size={14} className="shrink-0" aria-hidden="true" />
                  {c.email}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <section aria-labelledby="contact-form" className="rounded-[2.5rem] border-2 border-black p-6 sm:p-10 dark:border-white">
          <h2 id="contact-form" className="mb-6 text-2xl font-extrabold tracking-tight text-black dark:text-white">
            {t.formTitle}
          </h2>
          <ContactForm />
        </section>

        <aside aria-labelledby="seat" className="h-fit space-y-4 rounded-[2rem] border-2 border-black p-6 dark:border-white">
          <h2 id="seat" className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-stone-600 dark:text-stone-400">
            <MapPin size={14} className="text-green-600 dark:text-green-400" aria-hidden="true" />
            {t.addressTitle}
          </h2>
          <address className="whitespace-pre-line font-bold not-italic text-black dark:text-white">{dict.footer.address}</address>
          {maps ? (
            <ul className="flex flex-wrap gap-2">
              {[
                [maps.mapy_cz, dict.eventsPage.openMapy],
                [maps.google_maps, dict.eventsPage.openGoogle],
                [maps.osm, dict.eventsPage.openOsm],
              ].map(([href, label]) => (
                <li key={label}>
                  <a href={href} target="_blank" rel="noopener noreferrer" className={linkButton}>
                    {label}
                    <ExternalLink size={12} aria-hidden="true" />
                    <span className="sr-only">{dict.common.externalLink}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="text-xs font-medium text-stone-600 dark:text-stone-400">{t.mapHint}</p>
        </aside>
      </div>
    </PageShell>
  );
}
