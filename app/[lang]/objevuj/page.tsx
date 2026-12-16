import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { SECTIONS, type SectionKey } from '@/lib/showcase';
import { isSignedInMember, loadShowcase, publishedAlbums, publishedEntries } from '@/lib/showcase-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).showcasePage.title };
}

/** Rozcestník ukazuje jen sekce, které mají zveřejněný obsah. */
export default async function HubPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('showcase' as SiteModule, lang, `/${lang}/objevuj`);
  const t = (await getDictionary(lang)).showcasePage;
  const [entries, albums, config] = await Promise.all([publishedEntries(), publishedAlbums(), loadShowcase().catch(() => null)]);
  const member = await isSignedInMember();
  const sections = (Object.keys(SECTIONS) as SectionKey[]).filter((key) => {
    const s = SECTIONS[key];
    if ('members' in s && !member) return false;
    return entries.some((e) => e.kind === s.kind && (!('slug' in s) || e.slug === s.slug));
  });
  const links: [string, string][] = [
    ...sections.map((s): [string, string] => [`/${lang}/objevuj/${s}`, t.sections[s]]),
    ...(albums.length ? [[`/${lang}/galerie`, t.gallery] as [string, string]] : []),
    ...(config?.finance_public ? [[`/${lang}/hospodareni`, t.finance.title] as [string, string]] : []),
    [`/${lang}/napady`, t.ideas.title],
  ];
  return (
    <div className="workspace mx-auto max-w-3xl space-y-6 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      <ul className="grid gap-3 sm:grid-cols-2">
        {links.map(([href, label]) => (
          <li key={href}><Link href={href} className="block rounded-2xl border-2 border-black p-5 text-lg font-extrabold hover:border-green-600 focus-visible:ring-2 focus-visible:ring-green-500 dark:border-white">{label}</Link></li>
        ))}
      </ul>
    </div>
  );
}
