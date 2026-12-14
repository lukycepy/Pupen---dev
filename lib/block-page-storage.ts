import { ASSETS_BUCKET, BLOCK_PAGE_IMAGE_FOLDER } from '@/lib/block-page';
import { getServerSupabase } from '@/lib/supabase-server';

const ORPHAN_AGE_MS = 60 * 60 * 1000;

/**
 * Smaže nepoužívané obrázky stránky blokace, ať po odstranění nezůstávají veřejně dostupné (CUST-002):
 * právě nahrazený soubor hned, ostatní (nahrané a neuložené) po hodině. Volat jen po guardu.
 * Chyba úklidu nesmí shodit uložení nastavení.
 */
export async function cleanupBlockPageImages(previousUrl: string | null, currentUrl: string | null) {
  try {
    const bucket = getServerSupabase().storage.from(ASSETS_BUCKET);
    const { data, error } = await bucket.list(BLOCK_PAGE_IMAGE_FOLDER, { limit: 100, sortBy: { column: 'created_at', order: 'asc' } });
    if (error) throw error;
    const stale = (data ?? [])
      .map((file) => ({ path: `${BLOCK_PAGE_IMAGE_FOLDER}/${file.name}`, createdAt: Date.parse(file.created_at ?? '') }))
      .filter(({ path, createdAt }) => {
        const url = bucket.getPublicUrl(path).data.publicUrl;
        if (url === currentUrl) return false;
        return url === previousUrl || Date.now() - createdAt > ORPHAN_AGE_MS;
      })
      .map(({ path }) => path);
    if (stale.length) {
      const { error: removeError } = await bucket.remove(stale);
      if (removeError) throw removeError;
    }
  } catch (error) {
    console.error('[block-page] Úklid obrázků selhal:', error instanceof Error ? error.message : error);
  }
}
