import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { SiteModule } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await getDictionary((await params).lang)).officePage.assetsTitle };
}

/** Veřejné podklady: loga, fonty, barvy a šablony (DOC-027). Jen soubory s viditelností „veřejné“. */
export default async function AssetsPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = normalizeLocale((await params).lang);
  await ensureModuleVisible('office' as SiteModule, lang, `/${lang}/grafika`);
  const t = (await getDictionary(lang)).officePage;
  const { data } = await getServerSupabase().from('doc_files').select('id, title, folder').eq('visibility', 'public').gt('version', 0).order('folder').order('title').limit(300);
  const folders = [...new Set((data ?? []).map((f) => f.folder as string))];
  return (
    <div className="workspace mx-auto max-w-3xl space-y-6 px-4 py-10 text-black dark:text-white">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-black pb-5 dark:border-white">
        <h1 className="text-3xl font-extrabold tracking-tight">{t.assetsTitle}</h1>
        <Link href={`/${lang}/overeni`} className="text-sm font-bold underline">{t.verifyTitle}</Link>
      </header>
      <section className="space-y-2">
        <h2 className="text-xl font-extrabold">{t.palette}</h2>
        <ul className="flex flex-wrap gap-3 text-sm font-bold">
          {['#16a34a', '#22c55e', '#000000', '#ffffff'].map((color) => (
            <li key={color} className="flex items-center gap-2">
              <span aria-hidden="true" className="h-8 w-8 rounded-xl border-2 border-black dark:border-white" style={{ background: color }} />
              {color}
            </li>
          ))}
        </ul>
        <p className="text-sm font-medium">Inter · Montserrat</p>
      </section>
      {folders.length ? null : <p className="text-sm font-bold">{t.empty}</p>}
      {folders.map((folder) => (
        <section key={folder} className="space-y-2">
          {folder ? <h2 className="text-xl font-extrabold">{folder}</h2> : null}
          {data!.filter((f) => f.folder === folder).map((f) => (
            <a key={f.id as string} href={`/api/office/download?file=${f.id}`} className="block rounded-xl border-2 border-black p-3 text-sm font-bold hover:border-green-600 dark:border-white">{f.title}</a>
          ))}
        </section>
      ))}
    </div>
  );
}
