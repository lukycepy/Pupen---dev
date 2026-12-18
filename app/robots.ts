import type { MetadataRoute } from 'next';
import { getPublicBaseUrl } from '@/lib/public-base-url';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getPublicBaseUrl();
  // Sandbox: indexaci blokuje úplně (na ostré doméně se pravidlo nepoužije).
  if (process.env.PUPEN_SANDBOX === '1' || process.env.PUPEN_SANDBOX === 'true' || process.env.NEXT_PUBLIC_IS_SANDBOX === 'true' || process.env.NEXT_PUBLIC_IS_SANDBOX === '1' || baseUrl.includes('sandbox')) {
    return { rules: [{ userAgent: '*', disallow: '/' }] };
  }
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/cs/admin', '/en/admin', '/cs/clen', '/en/clen'] }],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
