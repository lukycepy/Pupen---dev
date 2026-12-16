import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_SHOWCASE, type Entry, type ShowcaseConfig } from '@/lib/showcase';
import { getSessionUser } from '@/lib/auth';
import { getModuleAccess } from '@/lib/public-content';
import type { SiteModule } from '@/lib/content';
import { getServerSupabase } from '@/lib/supabase-server';

const db = () => getServerSupabase();
export const SHOWCASE_KEY = 'showcase.config';

export async function loadShowcase(): Promise<ShowcaseConfig> {
  const { data, error } = await db().from('site_settings').select('value').eq('key', SHOWCASE_KEY).maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_SHOWCASE, ...((data?.value as Partial<ShowcaseConfig> | null) ?? {}) };
}

/** Modul viditelný pro návštěvníka i jeho nastavení; jinak null. */
export async function visibleShowcase(): Promise<ShowcaseConfig | null> {
  try {
    return (await getModuleAccess('showcase' as SiteModule)) === 'ok' ? await loadShowcase() : null;
  } catch {
    return null;
  }
}

export async function publishedEntries(): Promise<Entry[]> {
  const { data } = await db().from('showcase_entries').select('*').eq('published', true).order('position').order('title_cs').limit(500);
  return (data ?? []) as Entry[];
}

export async function publishedAlbums() {
  const { data } = await db().from('gallery_albums').select('id, slug, title_cs, title_en, taken_on, photos:gallery_photos(id)').eq('published', true).eq('gallery_photos.approved', true).order('taken_on', { ascending: false }).limit(200);
  return (data ?? []).filter((a) => (a.photos as { id: string }[]).length);
}

/** Přihlášený aktivní člen (pro sekce jen pro členy). */
export async function isSignedInMember(): Promise<boolean> {
  const session = await getSessionUser().catch(() => null);
  if (!session) return false;
  const { data } = await db().from('profiles').select('is_member, is_active').eq('id', session.user.id).maybeSingle();
  return !!data?.is_member && !!data.is_active;
}

/** Zmenší fotku, odstraní metadata (GPS) a přidá vodoznak s logem (WEB-016). */
export async function processPhoto(input: Buffer): Promise<{ full: Buffer; thumb: Buffer; blurry: boolean }> {
  const base = await sharp(input).rotate().resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true }).toBuffer();
  const { width = 1200 } = await sharp(base).metadata();
  const logo = await readFile(path.join(process.cwd(), 'public', 'logo.png'));
  const mark = await sharp(logo).resize({ width: Math.max(48, Math.round(width * 0.12)) }).ensureAlpha().composite([{ input: Buffer.from([255, 255, 255, 170]), raw: { width: 1, height: 1, channels: 4 }, tile: true, blend: 'dest-in' }]).png().toBuffer();
  const full = await sharp(base).composite([{ input: mark, gravity: 'southeast' }]).jpeg({ quality: 88 }).toBuffer();
  // Ostrost: rozptyl hran (Laplaceův filtr); u rozmazané fotky je skoro nulový.
  const edges = await sharp(base).greyscale().resize({ width: 800, withoutEnlargement: true }).convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], offset: 128 }).png().toBuffer();
  const blurry = (await sharp(edges).stats()).channels[0].stdev < 3;
  return { full, thumb: await sharp(full).resize({ width: 480 }).webp({ quality: 75 }).toBuffer(), blurry };
}
