import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Heart, Mail, Sprout, UserRound } from 'lucide-react';
import Cover from '@/app/components/content/Cover';
import PageIntro, { EmptyBox, PageShell } from '@/app/components/content/PageIntro';
import RichText from '@/app/components/content/RichText';
import { pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getContent } from '@/lib/public-content';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).aboutPage;
  return { title: t.metaTitle, description: t.metaDescription, alternates: { canonical: `/${lang}/o-spolku` } };
}

/** O spolku (WEB-010): poslání, historie a představení výboru. */
export default async function AboutPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('about', lang, `/${lang}/o-spolku`);
  const content = await getContent('about');
  if (!content) notFound();
  const dict = await getDictionary(lang);
  const t = dict.aboutPage;
  const intro = pick(content, 'intro', lang);
  const mission = pick(content, 'mission', lang);
  const history = pick(content, 'history', lang);
  const empty = !intro && !mission && !history && !content.committee.length;

  return (
    <PageShell>
      <PageIntro icon={Sprout} badge={t.badge} title={t.title} />
      {empty ? <EmptyBox icon={Sprout} text={t.empty} /> : null}
      {intro ? <RichText text={intro} className="text-lg" /> : null}

      {mission || history ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {mission ? (
            <section aria-labelledby="mission" className="rounded-[2rem] border-2 border-black p-6 sm:p-8 dark:border-white">
              <h2 id="mission" className="mb-4 flex items-center gap-2 text-2xl font-extrabold tracking-tight text-black dark:text-white">
                <Heart size={22} className="text-green-600 dark:text-green-400" aria-hidden="true" />
                {t.missionTitle}
              </h2>
              <RichText text={mission} />
            </section>
          ) : null}
          {history ? (
            <section aria-labelledby="history" className="rounded-[2rem] border-2 border-black p-6 sm:p-8 dark:border-white">
              <h2 id="history" className="mb-4 text-2xl font-extrabold tracking-tight text-black dark:text-white">
                {t.historyTitle}
              </h2>
              <RichText text={history} />
            </section>
          ) : null}
        </div>
      ) : null}

      {content.committee.length ? (
        <section aria-labelledby="committee" className="space-y-6">
          <h2 id="committee" className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
            {t.committeeTitle}
          </h2>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {content.committee.map((m) => (
              <li key={m.id} className="overflow-hidden rounded-[2rem] border-2 border-black dark:border-white">
                <Cover src={m.photo_url} alt={fmt(t.photoAlt, { name: m.name })} className="aspect-square w-full border-b-2 border-black dark:border-white" fallback={<UserRound size={48} />} />
                <div className="p-5">
                  <p className="text-lg font-extrabold text-black dark:text-white">{m.name}</p>
                  {pick(m, 'role', lang) ? <p className="text-xs font-black uppercase tracking-[0.12em] text-green-700 dark:text-green-400">{pick(m, 'role', lang)}</p> : null}
                  {m.email ? (
                    <a href={`mailto:${m.email}`} className="mt-3 inline-flex items-center gap-2 text-sm font-bold text-black underline-offset-4 hover:text-green-700 hover:underline dark:text-white dark:hover:text-green-400">
                      <Mail size={14} aria-hidden="true" />
                      {m.email}
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </PageShell>
  );
}
