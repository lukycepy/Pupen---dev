import React from 'react';
import type { Metadata } from 'next';
import Catalog from './Catalog';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.inventoryPage.title, alternates: { canonical: `/${normalizeLocale(lang)}/pujcovna` } };
}

/** Online půjčovna spolkového vybavení (INV-002). Data se čtou z /api/inventory. */
export default async function RentalPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('inventory' as SiteModule, lang, `/${lang}/pujcovna`);
  const t = (await getDictionary(lang)).inventoryPage;
  return (
    <div className="workspace bg-white px-4 py-10 text-black dark:bg-black dark:text-white">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="border-b-2 border-black pb-5 dark:border-white">
          <h1 className="text-3xl font-extrabold tracking-tight">{t.title}</h1>
          <p className="mt-2 text-sm font-medium text-stone-600 dark:text-stone-300">{t.subtitle}</p>
        </header>
        <Catalog />
      </div>
    </div>
  );
}
