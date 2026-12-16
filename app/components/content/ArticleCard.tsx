import Link from 'next/link';
import { Newspaper, Pin } from 'lucide-react';
import { formatDate, pick, type Lang } from '@/lib/content';
import type { Dictionary } from '@/lib/dictionary-types';
import type { ArticleListItem } from '@/lib/public-content';
import Cover, { thumbUrl } from './Cover';

export default function ArticleCard({ article, lang, dict }: { article: ArticleListItem; lang: Lang; dict: Dictionary }) {
  const title = pick(article, 'title', lang);
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-[2rem] border-2 border-black bg-white transition hover:-translate-y-1 hover:border-green-600 dark:border-white dark:bg-black dark:hover:border-green-500">
      <Cover src={thumbUrl(article.cover_image_url)} className="aspect-[16/9] w-full border-b-2 border-black dark:border-white" fallback={<Newspaper size={36} />} />
      <div className="flex flex-1 flex-col p-6">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] font-black uppercase tracking-[0.12em]">
          {article.is_featured ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-green-600 px-2.5 py-1 text-white dark:bg-green-500 dark:text-black">
              <Pin size={12} aria-hidden="true" />
              {dict.newsPage.featured}
            </span>
          ) : null}
          <span className="text-green-700 dark:text-green-400">{dict.taxonomy.articleCategories[article.category]}</span>
          <span className="text-stone-500 dark:text-stone-400">
            <time dateTime={article.published_at ?? undefined}>{formatDate(article.published_at, lang, { dateStyle: 'medium' })}</time>
          </span>
        </div>
        <h3 className="text-xl font-extrabold tracking-tight text-black dark:text-white">
          <Link href={`/${lang}/aktuality/${article.slug}`} className="after:absolute after:inset-0 focus:outline-none focus-visible:underline">
            {title}
          </Link>
        </h3>
        <p className="mt-3 line-clamp-3 text-sm font-medium text-stone-600 dark:text-stone-300">{pick(article, 'excerpt', lang)}</p>
        <span className="mt-auto pt-5 text-xs font-black uppercase tracking-[0.12em] text-green-700 group-hover:underline dark:text-green-400" aria-hidden="true">
          {dict.newsPage.readMore} →
        </span>
      </div>
    </article>
  );
}
