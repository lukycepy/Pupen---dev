import { CONTENT_MODULES, pick } from '@/lib/content';
import { getReadableModules, getReaderSupabase, listArticles, listEvents } from '@/lib/public-content';
import { getPublicBaseUrl } from '@/lib/public-base-url';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function xml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/**
 * RSS 2.0 feed novinek a akcí (WEB-021): /feed.xml?lang=cs|en. Jen veřejné moduly a veřejný obsah
 * (anonymní čtení, bez session), skryté moduly ve feedu nejsou.
 */
export async function GET(req: Request) {
  const lang = new URL(req.url).searchParams.get('lang') === 'en' ? 'en' : 'cs';
  const base = getPublicBaseUrl();
  const supabase = await getReaderSupabase({ withSession: false });
  const readable = await getReadableModules(CONTENT_MODULES, supabase);
  const [articles, events] = await Promise.all([
    readable.has('news') ? listArticles({ limit: 30, client: supabase }) : Promise.resolve([]),
    readable.has('events') ? listEvents({ scope: 'upcoming', limit: 30, client: supabase }) : Promise.resolve([]),
  ]);

  const items = [
    ...articles.map((a) => ({
      title: pick(a, 'title', lang),
      link: `${base}/${lang}/aktuality/${a.slug}`,
      description: pick(a, 'excerpt', lang),
      date: a.published_at ?? new Date().toISOString(),
      category: lang === 'en' ? 'News' : 'Aktuality',
    })),
    ...events.map((e) => ({
      title: pick(e, 'title', lang),
      link: `${base}/${lang}/akce/${e.slug}`,
      description: pick(e, 'description', lang).slice(0, 400),
      date: e.created_at,
      category: lang === 'en' ? 'Events' : 'Akce',
    })),
  ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${xml(lang === 'en' ? 'Pupen student association' : 'Studentský spolek Pupen')}</title>
<link>${base}/${lang}</link>
<description>${xml(lang === 'en' ? 'News and events of the Pupen student association' : 'Aktuality a akce Studentského spolku Pupen')}</description>
<language>${lang}</language>
<atom:link href="${base}/feed.xml?lang=${lang}" rel="self" type="application/rss+xml" />
${items
  .map(
    (i) => `<item>
<title>${xml(i.title)}</title>
<link>${xml(i.link)}</link>
<guid isPermaLink="true">${xml(i.link)}</guid>
<category>${xml(i.category)}</category>
<pubDate>${new Date(i.date).toUTCString()}</pubDate>
<description>${xml(i.description)}</description>
</item>`,
  )
  .join('\n')}
</channel>
</rss>
`;
  return new Response(body, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=300' } });
}
