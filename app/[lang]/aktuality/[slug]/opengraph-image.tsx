import { notFound } from 'next/navigation';
import { pick, SLUG_RE } from '@/lib/content';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { OG_CONTENT_TYPE, OG_SIZE, renderOg } from '@/lib/og';
import { getArticle, getModuleAccess } from '@/lib/public-content';

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const dynamic = 'force-dynamic';

/** OG obrázek článku bez titulní fotky; skrytý modul nebo neexistující článek = 404. */
export default async function Image({ params }: { params: Promise<{ lang: string; slug: string }> }) {
  const { lang: rawLang, slug } = await params;
  const lang = normalizeLocale(rawLang);
  if (!SLUG_RE.test(slug) || (await getModuleAccess('news')) !== 'ok') notFound();
  const article = await getArticle(slug);
  if (!article) notFound();
  const dict = await getDictionary(lang);
  return renderOg({ badge: dict.taxonomy.articleCategories[article.category], title: pick(article, 'title', lang), footer: dict.newsPage.badge });
}
