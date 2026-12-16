import { publicApi } from '@/lib/public-api';
import { getReaderSupabase, listArticles } from '@/lib/public-content';
import { getPublicBaseUrl } from '@/lib/public-base-url';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return publicApi(req, async () => {
    const articles = await listArticles({ client: await getReaderSupabase({ withSession: false }), limit: 50 });
    return articles.map((a) => ({ slug: a.slug, title_cs: a.title_cs, title_en: a.title_en, category: a.category, published_at: a.published_at, url: `${getPublicBaseUrl()}/cs/aktuality/${a.slug}` }));
  });
}
