import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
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
  if (!config?.enabled || !config.chat_public || killed()) notFound();
  return <Chat />;
}
