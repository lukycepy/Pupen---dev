import type { Metadata } from 'next';
import Link from 'next/link';
import { Newspaper, Rss, X } from 'lucide-react';
import ArticleCard from '@/app/components/content/ArticleCard';
import PageIntro, { EmptyBox, PageShell, activePillClass, pillClass } from '@/app/components/content/PageIntro';
import { ARTICLE_CATEGORIES, TAG_RE, type ArticleCategory } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { listArticles } from '@/lib/public-content';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = (await getDictionary(lang)).newsPage;
  return {
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: { canonical: `/${lang}/aktuality`, types: { 'application/rss+xml': `/feed.xml?lang=${normalizeLocale(lang)}` } },
  };
}

type Search = { kategorie?: string | string[]; stitek?: string | string[] };

/** Aktuality (WEB-004, WEB-047): filtr podle kategorie a štítku, připnuté články nahoře. */
export default async function NewsPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<Search> }) {
  const { lang: rawLang } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('news', lang, `/${lang}/aktuality`);
  const dict = await getDictionary(lang);
  const t = dict.newsPage;
  const sp = await searchParams;
  const rawCategory = typeof sp.kategorie === 'string' ? sp.kategorie : undefined;
  const category = ARTICLE_CATEGORIES.includes(rawCategory as ArticleCategory) ? (rawCategory as ArticleCategory) : undefined;
  const rawTag = typeof sp.stitek === 'string' ? sp.stitek.toLowerCase() : undefined;
  const tag = rawTag && TAG_RE.test(rawTag) ? rawTag : undefined;
  const articles = await listArticles({ category, tag });

  const href = (next: { kategorie?: string; stitek?: string }) => {
    const q = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]).toString();
    return `/${lang}/aktuality${q ? `?${q}` : ''}`;
  };

  return (
    <PageShell>
      <PageIntro icon={Newspaper} badge={t.badge} title={t.title} subtitle={t.subtitle}>
        <a href={`/feed.xml?lang=${lang}`} className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-green-700 hover:underline dark:text-green-400">
          <Rss size={14} aria-hidden="true" />
          {t.rss}
        </a>
      </PageIntro>

      <nav aria-label={t.filtersLabel} className="flex flex-wrap items-center gap-2">
        <Link href={href({ stitek: tag })} aria-current={!category ? 'page' : undefined} className={!category ? activePillClass : pillClass}>
          {t.allCategories}
        </Link>
        {ARTICLE_CATEGORIES.map((c) => (
          <Link key={c} href={href({ kategorie: c, stitek: tag })} aria-current={category === c ? 'page' : undefined} className={category === c ? activePillClass : pillClass}>
            {dict.taxonomy.articleCategories[c]}
          </Link>
        ))}
        {tag ? (
          <Link href={href({ kategorie: category })} className={activePillClass}>
            {fmt(t.tagFilter, { tag })}
            <X size={12} aria-hidden="true" />
            <span className="sr-only">{t.clearFilters}</span>
          </Link>
        ) : null}
      </nav>

      {articles.length === 0 ? (
        <EmptyBox icon={Newspaper} text={category || tag ? t.emptyFiltered : t.empty} />
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {articles.map((a) => (
            <ArticleCard key={a.id} article={a} lang={lang} dict={dict} />
          ))}
        </div>
      )}
    </PageShell>
  );
}
