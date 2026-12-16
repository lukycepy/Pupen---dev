import React from 'react';
import type { Metadata } from 'next';
import Board from './Board';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).boardPage.title };
}

export default async function BoardPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('board' as SiteModule, lang, `/${lang}/nastenka`);
  return <Board />;
}
