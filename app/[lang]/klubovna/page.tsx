import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Clock, DoorOpen, MapPin, ScrollText } from 'lucide-react';
import PageIntro, { EmptyBox, PageShell } from '@/app/components/content/PageIntro';
import RichText from '@/app/components/content/RichText';
import { pick } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getContent } from '@/lib/public-content';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).clubroomPage;
  return { title: t.metaTitle, description: t.metaDescription, alternates: { canonical: `/${lang}/klubovna` } };
}

/**
 * Provozní řád kluboven A341 / A237 (WEB-036). Jen informační stránka: rezervace kluboven (INV-016)
 * ani živý indikátor obsazenosti (WEB-037) se podle rozhodnutí neimplementují.
 */
export default async function ClubroomPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('clubroom', lang, `/${lang}/klubovna`);
  const content = await getContent('clubroom');
  if (!content) notFound();
  const dict = await getDictionary(lang);
  const t = dict.clubroomPage;
  const rules = pick(content, 'rules', lang);
  const intro = pick(content, 'intro', lang);

  return (
    <PageShell>
      <PageIntro icon={DoorOpen} badge={t.badge} title={t.title} subtitle={t.subtitle} />
      {intro ? <RichText text={intro} /> : null}

      {content.rooms.length ? (
        <section aria-labelledby="rooms" className="space-y-4">
          <h2 id="rooms" className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
            {t.roomsTitle}
          </h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {content.rooms.map((room) => (
              <li key={room.id} className="space-y-3 rounded-[2rem] border-2 border-black p-6 dark:border-white">
                <p className="text-3xl font-black tracking-tight text-green-700 dark:text-green-400">{room.code}</p>
                {pick(room, 'location', lang) ? (
                  <p className="flex items-start gap-2 text-sm font-medium text-stone-700 dark:text-stone-300">
                    <MapPin size={16} className="mt-0.5 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
                    <span>
                      <span className="sr-only">{t.location}: </span>
                      {pick(room, 'location', lang)}
                    </span>
                  </p>
                ) : null}
                {pick(room, 'hours', lang) ? (
                  <p className="flex items-start gap-2 text-sm font-medium text-stone-700 dark:text-stone-300">
                    <Clock size={16} className="mt-0.5 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
                    <span>
                      <span className="sr-only">{t.hours}: </span>
                      {pick(room, 'hours', lang)}
                    </span>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="rules" className="space-y-4">
        <h2 id="rules" className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-black dark:text-white">
          <ScrollText size={22} className="text-green-600 dark:text-green-400" aria-hidden="true" />
          {t.rulesTitle}
        </h2>
        {rules ? (
          <div className="rounded-[2rem] border-2 border-black p-6 sm:p-8 dark:border-white">
            <RichText text={rules} />
          </div>
        ) : (
          <EmptyBox icon={ScrollText} text={t.empty} />
        )}
      </section>
    </PageShell>
  );
}
