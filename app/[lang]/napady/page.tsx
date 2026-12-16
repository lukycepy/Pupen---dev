import React from 'react';
import type { Metadata } from 'next';
import IdeaForm from './IdeaForm';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).showcasePage.ideas.title };
}

export default async function IdeasPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('showcase' as SiteModule, lang, `/${lang}/napady`);
  const t = (await getDictionary(lang)).showcasePage.ideas;
  return (
    <div className="workspace mx-auto max-w-xl space-y-6 px-4 py-10 text-black dark:text-white">
      <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
      <p className="text-sm font-medium">{t.intro}</p>
      <IdeaForm />
    </div>
  );
}
