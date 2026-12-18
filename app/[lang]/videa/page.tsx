import React from 'react';
import type { Metadata } from 'next';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { latestVideos } from '@/lib/integrations-server';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).integrationsPage.videos.title };
}

/** Novinky z YouTube kanálu (INT-018, veřejný RSS bez klíče). Jen odkazy, žádné vložené přehrávače ani cookies. */
export default async function VideosPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('integrations' as SiteModule, lang, `/${lang}/videa`);
  const t = (await getDictionary(lang)).integrationsPage.videos;
  const videos = await latestVideos();
  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      {videos.length ? null : <p className="text-sm font-bold">{t.empty}</p>}
      {videos.map((v) => (
        <a key={v.id} href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noopener noreferrer" className="block rounded-xl border-2 border-black p-4 font-bold hover:border-green-600 dark:border-white">
          {v.title}
          <span className="block text-xs font-medium">{v.published ? new Date(v.published).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' }) : ''}</span>
        </a>
      ))}
    </div>
  );
}
