import React from 'react';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { loadShopConfig } from '@/lib/shop-server';

export const dynamic = 'force-dynamic';

/** Obchodní podmínky a reklamační řád (SHP-038): text ze správy, jinak výchozí znění ze slovníku. */
export default async function TermsPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('shop' as SiteModule, lang, `/${lang}/eshop/podminky`);
  const t = (await getDictionary(lang)).shopPage;
  const config = await loadShopConfig().catch(() => null);
  const custom = lang === 'en' ? config?.terms_en || config?.terms_cs : config?.terms_cs;
  return (
    <article className="mx-auto max-w-3xl space-y-4 px-4 py-10 text-black dark:text-white">
      <h1 className="text-3xl font-extrabold tracking-tight">{t.termsLink}</h1>
      <p className="whitespace-pre-line leading-relaxed">{custom || t.defaultTerms}</p>
    </article>
  );
}
