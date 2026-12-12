import type { Metadata } from 'next';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { getDictionary } from '@/lib/get-dictionary';
import { globalSearch, type GlobalSearchItem } from '@/lib/search/global';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { title: lang === 'en' ? 'Search' : 'Hledat', robots: { index: false, follow: true } };
}

/** Veřejné výsledky sjednoceného vyhledávání (funguje i bez JS; paleta Ctrl+K sem vede přes Enter). */
export default async function HledatPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang: raw } = await params;
  const lang = raw === 'en' ? 'en' : 'cs';
  const sp = (await searchParams) || {};
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 80) : '';
  const dict = await getDictionary(lang);
  const t = dict.globalSearch;
  const items = q.trim().length >= 2 ? await globalSearch(q, lang, { scope: 'public', profile: null }, 40) : [];

  const groups = new Map<string, GlobalSearchItem[]>();
  for (const it of items) {
    if (!groups.has(it.type)) groups.set(it.type, []);
    groups.get(it.type)!.push(it);
  }

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-black pt-24 pb-32">
      <div className="max-w-3xl mx-auto px-4 sm:px-6">
        <h1 className="text-4xl md:text-5xl font-black tracking-tighter text-stone-900 dark:text-white mb-6">{t.button}</h1>
        <form action={`/${lang}/hledat`} method="get" role="search" className="relative mb-8">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            name="q"
            defaultValue={q}
            placeholder={t.placeholder}
            aria-label={t.button}
            className="w-full rounded-2xl border-2 border-black bg-white pl-12 pr-4 py-4 font-bold text-black dark:border-white dark:bg-black dark:text-white outline-none focus:ring-2 focus:ring-green-500"
          />
        </form>
        {q.trim().length < 2 ? (
          <p className="text-stone-500 font-medium">{t.hint}</p>
        ) : items.length === 0 ? (
          <p className="text-stone-500 font-bold">{t.noResults}</p>
        ) : (
          [...groups.entries()].map(([type, list]) => (
            <section key={type} className="mb-8">
              <h2 className="text-[11px] font-black uppercase tracking-widest text-stone-400 mb-2">{(t.groups as Record<string, string>)[type] || type}</h2>
              <ul className="space-y-2">
                {list.map((it) => (
                  <li key={it.id}>
                    {it.external ? (
                      <a href={it.href} target="_blank" rel="noopener noreferrer" className="block rounded-2xl border-2 border-transparent bg-white p-4 hover:border-green-600 dark:bg-stone-950">
                        <div className="font-black text-stone-900 dark:text-white">{it.title}</div>
                        {it.subtitle ? <div className="text-sm text-stone-500">{it.subtitle}</div> : null}
                      </a>
                    ) : (
                      <Link href={it.href} className="block rounded-2xl border-2 border-transparent bg-white p-4 hover:border-green-600 dark:bg-stone-950">
                        <div className="font-black text-stone-900 dark:text-white">{it.title}</div>
                        {it.subtitle ? <div className="text-sm text-stone-500">{it.subtitle}</div> : null}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
