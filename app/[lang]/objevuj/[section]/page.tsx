import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import RichText from '@/app/components/content/RichText';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { SECTIONS, isSection } from '@/lib/showcase';
import { isSignedInMember, publishedEntries } from '@/lib/showcase-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string; section: string }> }): Promise<Metadata> {
  const { lang, section } = await params;
  return { title: isSection(section) ? (await getDictionary(lang)).showcasePage.sections[section] : undefined };
}

export default async function SectionPage({ params }: { params: Promise<{ lang: string; section: string }> }) {
  const { lang: raw, section } = await params;
  const lang = normalizeLocale(raw);
  if (!isSection(section)) notFound();
  await ensureModuleVisible('showcase' as SiteModule, lang, `/${lang}/objevuj/${section}`);
  const s = SECTIONS[section];
  // Studentské výhody (WEB-035) jsou jen pro členy.
  if ('members' in s && !(await isSignedInMember())) redirect(`/${lang}/clen`);
  const rows = (await publishedEntries()).filter((e) => e.kind === s.kind && (!('slug' in s) || e.slug === s.slug));
  if (!rows.length) notFound();
  const t = (await getDictionary(lang)).showcasePage;
  const text = (cs: string, en: string) => (lang === 'en' && en) || cs;
  // Slovníček řadíme podle abecedy, ostatní podle pořadí z administrace.
  if (s.kind === 'glossary') rows.sort((a, b) => text(a.title_cs, a.title_en).localeCompare(text(b.title_cs, b.title_en), lang));
  return (
    <div className="workspace mx-auto max-w-3xl space-y-5 px-4 py-10 text-black dark:text-white">
      <Link href={`/${lang}/objevuj`} className="text-sm font-bold underline">{t.title}</Link>
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.sections[section]}</h1>
      {rows.map((e) => (
        <article key={e.id} className={s.kind === 'page' ? 'space-y-3' : `space-y-2 rounded-2xl border-2 border-black p-5 dark:border-white ${s.kind === 'timeline' ? 'border-l-8' : ''}`}>
          {s.kind === 'timeline' && e.meta ? <p className="text-sm font-extrabold text-green-700 dark:text-green-400">{e.meta}</p> : null}
          {s.kind === 'page' ? null : <h2 className="text-xl font-extrabold">{text(e.title_cs, e.title_en)}</h2>}
          <RichText text={text(e.body_cs, e.body_en)} />
          {s.kind === 'place' && e.meta ? (
            <a href={`https://mapy.cz/zakladni?q=${encodeURIComponent(e.meta)}`} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-bold underline">{t.map}: {e.meta}</a>
          ) : null}
          {(s.kind === 'project' || s.kind === 'position' || s.kind === 'perk') && e.meta.startsWith('https://') ? (
            <a href={e.meta} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-bold underline">{t.more}</a>
          ) : null}
          {s.kind === 'position' ? <Link href={`/${lang}/kontakt`} className="block text-sm font-bold underline">{t.apply}</Link> : null}
        </article>
      ))}
    </div>
  );
}
