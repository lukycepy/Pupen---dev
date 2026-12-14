'use client';

import { useQuery } from '@tanstack/react-query';
import { parsePublicSettings, type PublicSiteSettings } from '@/lib/site-settings';

export const PUBLIC_SITE_SETTINGS_QUERY_KEY = ['public-site-settings'] as const;

/** Veřejná nastavení webu z /api/site/settings (výchozí hodnoty, dokud se nenačtou). */
export function usePublicSiteSettings() {
  return useQuery<PublicSiteSettings>({
    queryKey: PUBLIC_SITE_SETTINGS_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch('/api/site/settings', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as PublicSiteSettings;
    },
    staleTime: 60_000,
    placeholderData: parsePublicSettings([]),
  });
}
