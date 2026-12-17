import { revalidateTag, unstable_cache } from 'next/cache';

/** DEV-010: krátká cache veřejných výpisů pro nepřihlášené; admin zápis ji hned zneplatní. */
export const PUBLIC_CONTENT_TAG = 'public-content';
export const PUBLIC_CONTENT_TTL = 60;

export function cachedPublic<T>(key: string[], load: () => Promise<T>): Promise<T> {
  return unstable_cache(load, ['public-content', ...key], { tags: [PUBLIC_CONTENT_TAG], revalidate: PUBLIC_CONTENT_TTL })();
}

export function revalidatePublicContent(): void {
  try {
    revalidateTag(PUBLIC_CONTENT_TAG, { expire: 0 });
  } catch {
    // Mimo request (skripty, testy) není co zneplatnit.
  }
}
