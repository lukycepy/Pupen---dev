import type { Metadata } from 'next';
import Comments from '@/app/components/board/Comments';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { ArrowLeft, Pin, Tag } from 'lucide-react';
import ArticleToc from '@/app/components/content/ArticleToc';
import HelpfulRating from '@/app/components/content/HelpfulRating';
import ShareBar from '@/app/components/content/ShareBar';
import ArticleCard from '@/app/components/content/ArticleCard';
import Cover from '@/app/components/content/Cover';
import { PageShell, pillClass } from '@/app/components/content/PageIntro';
import RichText from '@/app/components/content/RichText';
import { SLUG_RE, formatDate, pick } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { ensureModuleVisible } from '@/lib/module-page';
import { getArticle, relatedArticles } from '@/lib/public-content';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { TOC_MIN_HEADINGS, headingsOf, parseBlocks, readingMinutes } from '@/lib/rich-text';
import { articleJsonLd, jsonLdString } from '@/lib/seo';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ lang: string; slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { lang: rawLang, slug } = await params;
  const lang = normalizeLocale(rawLang);
  const article = SLUG_RE.test(slug) ? await getArticle(slug) : null;
  if (!article) return { title: (await getDictionary(lang)).newsPage.metaTitle };
  const title = pick(article, 'title', lang);
  const description = pick(article, 'excerpt', lang);
  return {
    title,
    description,
    alternates: { canonical: `/${lang}/aktuality/${slug}`, languages: { cs: `/cs/aktuality/${slug}`, en: `/en/aktuality/${slug}` } },
    openGraph: { type: 'article', title, description, publishedTime: article.published_at ?? undefined, ...(article.cover_image_url ? { images: [{ url: article.cover_image_url }] } : {}) },
  };
}

export default async function ArticlePage({ params }: Params) {
  const { lang: rawLang, slug } = await params;
  const lang = normalizeLocale(rawLang);
  await ensureModuleVisible('news', lang, `/${lang}/aktuality/${slug}`);
  if (!SLUG_RE.test(slug)) notFound();
  const article = await getArticle(slug);
  if (!article) notFound();
  const dict = await getDictionary(lang);
  const t = dict.newsPage;
  const related = await relatedArticles(article);
  const content = pick(article, 'content', lang);
  const minutes = readingMinutes(content);
  const headings = headingsOf(parseBlocks(content));
  const base = getPublicBaseUrl();
  const url = `${base}/${lang}/aktuality/${slug}`;
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 240 });
  const ld = articleJsonLd({ article, title: pick(article, 'title', lang), description: pick(article, 'excerpt', lang), url, base, publisher: 'Studentský spolek Pupen', lang });

  return (
    <PageShell narrow>
      <Link href={`/${lang}/aktuality`} className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-[0.12em] text-black hover:text-green-700 dark:text-white dark:hover:text-green-400">
        <ArrowLeft size={14} aria-hidden="true" />
        {t.back}
      </Link>

      <article className="space-y-8">
        <header className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-black uppercase tracking-[0.12em]">
            {article.is_featured ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-green-600 px-2.5 py-1 text-white dark:bg-green-500 dark:text-black">
                <Pin size={12} aria-hidden="true" />
                {t.featured}
              </span>
            ) : null}
            <Link href={`/${lang}/aktuality?kategorie=${article.category}`} className="text-green-700 hover:underline dark:text-green-400">
              {dict.taxonomy.articleCategories[article.category]}
            </Link>
            <span className="text-stone-600 dark:text-stone-400">
              <time dateTime={article.published_at ?? undefined}>{fmt(t.publishedOn, { date: formatDate(article.published_at, lang, { dateStyle: 'long' }) })}</time>
            </span>
            <span className="text-stone-600 dark:text-stone-400">{fmt(dict.common.minutesRead, { count: minutes })}</span>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-black sm:text-5xl dark:text-white">{pick(article, 'title', lang)}</h1>
          {pick(article, 'excerpt', lang) ? <p className="text-lg font-medium text-stone-700 dark:text-stone-300">{pick(article, 'excerpt', lang)}</p> : null}
        </header>

        {article.cover_image_url ? (
          <Cover src={article.cover_image_url} className="w-full rounded-[2rem] border-2 border-black dark:border-white" />
        ) : null}

        {headings.length >= TOC_MIN_HEADINGS ? <ArticleToc headings={headings} title={dict.common.toc} /> : null}

        <RichText text={content} />

        {article.tags.length ? (
          <div className="flex flex-wrap items-center gap-2 border-t-2 border-black pt-6 dark:border-white">
            <Tag size={16} className="text-green-600 dark:text-green-400" aria-hidden="true" />
            <span className="sr-only">{t.tagsLabel}</span>
            {article.tags.map((tag) => (
              <Link key={tag} href={`/${lang}/aktuality?stitek=${encodeURIComponent(tag)}`} className={`${pillClass} hover:border-green-600 hover:text-green-700 dark:hover:border-green-500 dark:hover:text-green-400`}>
                #{tag}
              </Link>
            ))}
          </div>
        ) : null}
      </article>

      <ShareBar url={url} title={pick(article, 'title', lang)} qr={qr} />
      <HelpfulRating slug={article.slug} />
      <Comments target="article" id={article.id} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />

      {related.length ? (
        <section aria-labelledby="related-articles" className="space-y-6 pt-6">
          <h2 id="related-articles" className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
            {t.related}
          </h2>
          <div className="grid gap-6 sm:grid-cols-2">
            {related.map((a) => (
              <ArticleCard key={a.id} article={a} lang={lang} dict={dict} />
            ))}
          </div>
        </section>
      ) : null}
    </PageShell>
  );
}
