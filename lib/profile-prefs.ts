import { isHttpsUrl } from '@/lib/content';

/** Sociální sítě v profilu (volitelné, prázdný řetězec = nevyplněno). */
export const SOCIAL_KEYS = ['instagram', 'facebook', 'linkedin', 'web'] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];
export type Socials = Record<SocialKey, string>;

/** E-mailová upozornění (výchozí vše vypnuto). */
export const NOTIFY_KEYS = ['events', 'news', 'reports'] as const;
export type NotifyKey = (typeof NOTIFY_KEYS)[number];
export type NotifyPrefs = Record<NotifyKey, boolean>;

export function normalizeSocials(value: unknown): Socials {
  const o = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(SOCIAL_KEYS.map((k) => [k, typeof o[k] === 'string' && isHttpsUrl(o[k] as string) ? (o[k] as string) : ''])) as Socials;
}

export function normalizeNotify(value: unknown): NotifyPrefs {
  const o = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(NOTIFY_KEYS.map((k) => [k, o[k] === true])) as NotifyPrefs;
}
