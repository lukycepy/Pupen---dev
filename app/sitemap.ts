import type { MetadataRoute } from 'next';
import { CONTENT_MODULES, MODULE_PATHS, type SiteModule } from '@/lib/content';
import { getReadableModules, getReaderSupabase, listArticles, listEvents } from '@/lib/public-content';
import { getPublicBaseUrl } from '@/lib/public-base-url';

// Sitemap závisí na viditelnosti modulů (CUST-001), proto se nevykresluje při buildu (pravidlo 8).
export const dynamic = 'force-dynamic';

const LANGS = ['cs', 'en'] as const;

function entry(baseUrl: string, path: string, priority: number, lastModified?: string): MetadataRoute.Sitemap {
  return LANGS.map((lang) => ({
    url: `${baseUrl}/${lang}${path}`,
    lastModified,
    changeFrequency: 'weekly' as const,
    priority,
    alternates: { languages: { cs: `${baseUrl}/cs${path}`, en: `${baseUrl}/en${path}` } },
  }));
}

/** Jen anonymně čitelný obsah: skryté a členské moduly ani neveřejné akce do sitemapy nepatří. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getPublicBaseUrl();
  const supabase = await getReaderSupabase({ withSession: false });
  const readable = await getReadableModules<SiteModule>([...CONTENT_MODULES, 'calendar', 'polls', 'partners'], supabase);
  const [articles, events] = await Promise.all([
    readable.has('news') ? listArticles({ limit: 500, client: supabase }) : Promise.resolve([]),
    readable.has('events') ? listEvents({ scope: 'all', limit: 500, client: supabase }) : Promise.resolve([]),
  ]);
  return [
    ...entry(baseUrl, '', 1),
    ...CONTENT_MODULES.filter((m) => readable.has(m) && m !== 'links').flatMap((m) => entry(baseUrl, `/${MODULE_PATHS[m]}`, 0.8)),
    ...(readable.has('calendar') ? entry(baseUrl, '/kalendar', 0.7) : []),
    ...(readable.has('polls') ? entry(baseUrl, '/ankety', 0.5) : []),
    ...(readable.has('partners') ? entry(baseUrl, '/partneri', 0.5) : []),
    ...articles.flatMap((a) => entry(baseUrl, `/aktuality/${a.slug}`, 0.6, a.published_at ?? undefined)),
    ...events.filter((e) => e.visibility === 'public').flatMap((e) => entry(baseUrl, `/akce/${e.slug}`, 0.6)),
  ];
}
