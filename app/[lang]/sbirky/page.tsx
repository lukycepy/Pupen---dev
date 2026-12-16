import React from 'react';
import type { Metadata } from 'next';
import type { SiteModule } from '@/lib/content';
import { money, withoutReversed } from '@/lib/finance';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { title: (await getDictionary(lang)).collectionsPage.title, alternates: { canonical: `/${normalizeLocale(lang)}/sbirky` } };
}

/** Jen zveřejněné sbírky a jejich součet, žádné jednotlivé platby ani jména. */
async function loadCollections() {
  try {
    const db = getServerSupabase();
    const { data, error } = await db.from('fin_collections').select('id, title_cs, title_en, description_cs, description_en, target').eq('is_public', true);
    if (error) throw error;
    return await Promise.all(
      (data ?? []).map(async (c) => {
        const tx = await db.from('fin_transactions').select('id, storno_of, amount, source').eq('collection_id', c.id).limit(10000);
        if (tx.error) throw tx.error;
        // Vybrané peníze = příjmy minus vratky dárcům; útrata ze sbírky teploměr nesnižuje.
        const raised = withoutReversed(tx.data).reduce((s, x) => s + (Number(x.amount) > 0 || x.source === 'refund' ? Number(x.amount) : 0), 0);
        return { ...c, raised };
      }),
    );
  } catch (error) {
    console.error('[sbirky]', error instanceof Error ? error.message : error);
    return [];
  }
}

/** Veřejný teploměr sbírek (FIN-047). Service role bez přihlášení: ven jde jen název, cíl a součet. */
export default async function CollectionsPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('finance' as SiteModule, lang, `/${lang}/sbirky`);
  const t = (await getDictionary(lang)).collectionsPage;
  const items = await loadCollections();
  return (
    <div className="bg-white px-4 py-10 text-black dark:bg-black dark:text-white">
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="text-3xl font-extrabold tracking-tight">{t.title}</h1>
        {items.length ? null : <p className="text-sm font-medium">{t.empty}</p>}
        {items.map((c) => {
          const percent = Math.min(100, Math.max(0, Math.round((c.raised / Number(c.target)) * 100)));
          const title = lang === 'en' ? c.title_en || c.title_cs : c.title_cs;
          return (
            <section key={c.id} className="space-y-2 rounded-2xl border-2 border-black p-5 dark:border-white">
              <h2 className="text-xl font-extrabold">{title}</h2>
              <p className="whitespace-pre-line text-sm font-medium">{lang === 'en' ? c.description_en || c.description_cs : c.description_cs}</p>
              <div role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-4 overflow-hidden rounded-full border-2 border-black dark:border-white">
                <div className="h-full bg-green-600 dark:bg-green-500" style={{ width: `${percent}%` }} />
              </div>
              <p className="text-sm font-bold">{fmt(t.raised, { raised: money(c.raised), target: money(Number(c.target)), percent })}</p>
            </section>
          );
        })}
      </div>
    </div>
  );
}
