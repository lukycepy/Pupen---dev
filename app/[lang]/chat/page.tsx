import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import Chat from './Chat';
import { getSessionUser } from '@/lib/auth';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).chatPage.title, robots: { index: false } };
}

export default async function ChatPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('chat' as SiteModule, lang, `/${lang}/chat`);
  if (!(await getSessionUser().catch(() => null))) redirect(`/${lang}/prihlaseni`);
  return <Chat />;
}
