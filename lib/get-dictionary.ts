import type { Dictionary, Locale } from './dictionary-types';
import { applyOverrides } from './admin-tools';

const dictionaries: Record<Locale, () => Promise<Dictionary>> = {
  cs: () => import('../dictionaries/cs.json').then((module) => module.default as Dictionary),
  en: () => import('../dictionaries/en.json').then((module) => module.default as Dictionary),
};

type DictionaryCacheEntry = { value: Dictionary; atMs: number };

type GlobalWithDictionaryCache = typeof globalThis & {
  __PUPEN_DICTIONARY_CACHE__?: Partial<Record<Locale, DictionaryCacheEntry>>;
};

const cache: Partial<Record<Locale, DictionaryCacheEntry>> =
  (globalThis as GlobalWithDictionaryCache).__PUPEN_DICTIONARY_CACHE__ || {};
(globalThis as GlobalWithDictionaryCache).__PUPEN_DICTIONARY_CACHE__ = cache;

export function normalizeLocale(locale: string): Locale {
  return locale === 'en' ? 'en' : 'cs';
}

function getDictionaryCacheTtlMs(): number {
  const raw = process.env.PUPEN_DICTIONARY_CACHE_TTL_MS;
  const parsed = raw ? Number(raw) : NaN;
  if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  return process.env.NODE_ENV === 'development' ? 0 : 30 * 60 * 1000;
}

export function invalidateDictionaryCache(locale?: Locale) {
  if (locale) {
    delete cache[locale];
    return;
  }
  for (const k of Object.keys(cache) as Locale[]) {
    delete cache[k];
  }
}

/** Texty upravené v administraci. Chyba nebo vypnutý modul = původní slovník. */
async function withOverrides(lang: Locale, dict: Dictionary): Promise<Dictionary> {
  try {
    const { adminToolsOn } = await import('./admin-tools-server');
    if (!(await adminToolsOn())) return dict;
    const { getServerSupabase } = await import('./supabase-server');
    const { data } = await getServerSupabase().from('ui_texts').select('key, value').eq('lang', lang).abortSignal(AbortSignal.timeout(2000));
    return applyOverrides(dict, (data ?? []) as { key: string; value: string }[]);
  } catch {
    return dict;
  }
}

export async function getDictionary(locale: string): Promise<Dictionary> {
  const l = normalizeLocale(locale);
  const ttlMs = getDictionaryCacheTtlMs();
  const hit = cache[l];
  if (hit && ttlMs > 0 && Date.now() - hit.atMs < ttlMs) return hit.value;

  const dict = await withOverrides(l, await dictionaries[l]());
  cache[l] = { value: dict, atMs: Date.now() };
  return dict;
}
