import React from 'react';
import type { Metadata } from 'next';
import Chat from './Chat';
import { killed, loadAiConfig } from '@/lib/ai-server';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).aiPage.title };
}

export default async function AssistantPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('ai' as SiteModule, lang, `/${lang}/pomocnik`);
  const config = await loadAiConfig().catch(() => null);
  if (!config?.enabled || !config.chat_public || killed()) {
    // Modul je viditelný, ale pomocník ještě není zapnutý: srozumitelná stránka místo 404.
    const t = (await getDictionary(lang)).aiPage;
    return (
      <div className="workspace mx-auto max-w-xl space-y-4 px-4 py-16 text-black dark:text-white">
        <h1 className="border-b-2 border-black pb-5 text-3xl font-extrabold tracking-tight dark:border-white">{t.title}</h1>
        <p className="text-sm font-medium">{t.disabledText}</p>
      </div>
    );
  }
  return <Chat />;
}
