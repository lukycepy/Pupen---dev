import React from 'react';
import type { Metadata } from 'next';
import Claims from './Claims';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).claimsPage.title, robots: { index: false } };
}

export default async function ClaimsPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('finance' as SiteModule, lang, `/${lang}/clen/proplaceni`);
  const t = (await getDictionary(lang)).claimsPage;
  return (
    <div className="workspace bg-white px-4 py-10 text-black dark:bg-black dark:text-white">
      <div className="mx-auto max-w-2xl space-y-6">
        <h1 className="text-3xl font-extrabold tracking-tight">{t.title}</h1>
        <Claims />
      </div>
    </div>
  );
}
