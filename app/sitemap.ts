import type { MetadataRoute } from 'next';
import { getPublicBaseUrl } from '@/lib/public-base-url';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getPublicBaseUrl();
  return (['cs', 'en'] as const).map((lang) => ({
    url: `${baseUrl}/${lang}`,
    changeFrequency: 'weekly',
    priority: 1,
    alternates: { languages: { cs: `${baseUrl}/cs`, en: `${baseUrl}/en` } },
  }));
}
