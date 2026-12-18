/* eslint-disable @next/next/no-img-element -- fotky vydává vlastní API s kontrolou zveřejnění */
import React from 'react';
import { notFound } from 'next/navigation';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

export default async function AlbumPage({ params }: { params: Promise<{ lang: string; slug: string }> }) {
  const { lang: raw, slug } = await params;
  const lang = normalizeLocale(raw);
  await ensureModuleVisible('showcase' as SiteModule, lang, `/${lang}/galerie/${encodeURIComponent(slug)}`);
  const { data: album } = await getServerSupabase().from('gallery_albums').select('slug, title_cs, title_en, taken_on, photos:gallery_photos(id, created_at, alt)').eq('slug', slug).eq('published', true).eq('gallery_photos.approved', true).maybeSingle();
  if (!album) notFound();
  const t = (await getDictionary(lang)).showcasePage;
  const title = (lang === 'en' && album.title_en) || (album.title_cs as string);
  const photos = (album.photos as { id: string; created_at: string }[]).sort((a, b) => a.created_at.localeCompare(b.created_at));
  return (
    <div className="workspace mx-auto max-w-4xl space-y-6 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{title}</h1>
      {photos.length ? <a href={`/api/gallery/${album.slug}/zip`} download className="inline-block rounded-xl border-2 border-black px-4 py-2 text-sm font-bold dark:border-white">{t.downloadAll}</a> : null}
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {photos.map((p, i) => (
          <li key={p.id}>
            <a href={`/api/gallery/photo/${p.id}`} download className="block overflow-hidden rounded-xl border-2 border-black dark:border-white">
              <img decoding="async" src={`/api/gallery/photo/${p.id}?size=thumb`} alt={(p as { alt?: string }).alt || `${title} ${i + 1}`} loading="lazy" className="aspect-square w-full object-cover" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
