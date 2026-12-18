/* eslint-disable @next/next/no-img-element -- fotky vydává vlastní API s kontrolou zveřejnění */
import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { publishedAlbums } from '@/lib/showcase-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).showcasePage.gallery };
}

export default async function GalleryPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('showcase' as SiteModule, lang, `/${lang}/galerie`);
  const t = (await getDictionary(lang)).showcasePage;
  const albums = await publishedAlbums();
  return (
    <div className="workspace mx-auto max-w-4xl space-y-6 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.gallery}</h1>
      {albums.length ? null : <p className="text-sm font-bold">{t.noAlbums}</p>}
      <ul className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
        {albums.map((a) => (
          <li key={a.id as string}>
            <Link href={`/${lang}/galerie/${a.slug}`} className="block overflow-hidden rounded-2xl border-2 border-black hover:border-green-600 dark:border-white">
              <img decoding="async" src={`/api/gallery/photo/${(a.photos as { id: string }[])[0].id}?size=thumb`} alt="" loading="lazy" className="aspect-video w-full object-cover" />
              <span className="block p-3 font-extrabold">{(lang === 'en' && a.title_en) || a.title_cs}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
