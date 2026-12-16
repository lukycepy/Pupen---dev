import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import Store from './Store';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { title: (await getDictionary(lang)).shopPage.title, alternates: { canonical: `/${normalizeLocale(lang)}/eshop` } };
}

export default async function ShopPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('shop' as SiteModule, lang, `/${lang}/eshop`);
  const t = (await getDictionary(lang)).shopPage;
  return (
    <div className="workspace bg-white px-4 py-10 text-black dark:bg-black dark:text-white">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-black pb-5 dark:border-white">
          <h1 className="text-3xl font-extrabold tracking-tight">{t.title}</h1>
          <Link href={`/${lang}/eshop/podminky`} className="text-sm font-bold underline">
            {t.termsLink}
          </Link>
        </header>
        <Store />
      </div>
    </div>
  );
}
