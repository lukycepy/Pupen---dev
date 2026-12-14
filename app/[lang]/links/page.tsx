import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ExternalLink, Link2 } from 'lucide-react';
import { EmptyBox } from '@/app/components/content/PageIntro';
import { pick } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getContent } from '@/lib/public-content';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).linksPage;
  return { title: t.metaTitle, description: t.metaDescription, alternates: { canonical: `/${lang}/links` } };
}

/** Rychlý mobilní rozcestník pro Instagram bio (WEB-055): pupen.org/links přesměruje proxy na /cs/links. */
export default async function LinksPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('links', lang, `/${lang}/links`);
  const content = await getContent('links');
  if (!content) notFound();
  const dict = await getDictionary(lang);
  const t = dict.linksPage;
  const intro = pick(content, 'intro', lang);
  const base =
    'flex w-full items-center justify-between gap-3 rounded-2xl border-2 px-5 py-4 text-left text-base font-extrabold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-black';
  const normal = `${base} border-black bg-white text-black hover:border-green-600 hover:bg-green-600 hover:text-white dark:border-white dark:bg-black dark:text-white dark:hover:border-green-500 dark:hover:bg-green-500 dark:hover:text-black`;
  const highlight = `${base} border-green-600 bg-green-600 text-white hover:border-green-500 hover:bg-green-500 dark:border-green-500 dark:bg-green-500 dark:text-black dark:hover:bg-green-400`;

  return (
    <div className="min-h-screen bg-white px-4 py-12 text-black dark:bg-black dark:text-white">
      <div className="mx-auto max-w-md space-y-6 text-center">
        <div className="relative mx-auto h-20 w-20">
          <Image src="/logo.png" alt={dict.nav.logoAlt} fill sizes="80px" className="logo-outline object-contain" />
        </div>
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">{t.title}</h1>
          <p className="mt-2 text-sm font-medium text-stone-700 dark:text-stone-300">{intro || t.subtitle}</p>
        </div>
        {content.items.length === 0 ? (
          <EmptyBox icon={Link2} text={t.empty} />
        ) : (
          <ul className="space-y-3">
            {content.items.map((item) => {
              const label = pick(item, 'label', lang);
              const external = /^https:/.test(item.url);
              const internal = item.url.startsWith('/');
              const className = item.highlight ? highlight : normal;
              return (
                <li key={item.id}>
                  {internal ? (
                    <Link href={item.url} className={className}>
                      <span>{label}</span>
                    </Link>
                  ) : (
                    <a href={item.url} className={className} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                      <span>{label}</span>
                      {external ? (
                        <>
                          <ExternalLink size={16} aria-hidden="true" className="shrink-0" />
                          <span className="sr-only">{dict.common.externalLink}</span>
                        </>
                      ) : null}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Link href={`/${lang}`} className="inline-block text-xs font-black uppercase tracking-[0.12em] text-green-700 hover:underline dark:text-green-400">
          {t.web}
        </Link>
      </div>
    </div>
  );
}
