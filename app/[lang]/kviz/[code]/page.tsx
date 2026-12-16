import React from 'react';
import { notFound } from 'next/navigation';
import QuizPlayer from './QuizPlayer';
import type { SiteModule } from '@/lib/content';
import { normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ lang: string; code: string }> }) {
  const { lang: raw, code } = await params;
  const lang = normalizeLocale(raw);
  if (!/^[a-z0-9]{6}$/.test(code)) notFound();
  await ensureModuleVisible('board' as SiteModule, lang, `/${lang}/kviz/${code}`);
  return <QuizPlayer code={code} />;
}
