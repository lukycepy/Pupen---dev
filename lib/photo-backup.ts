import { s3Config, s3Put } from '@/lib/s3';
import { getServerSupabase } from '@/lib/supabase-server';

/** Kopie schválených fotek z galerie do externího úložiště (INT-039); bez S3_* nedělá nic. */
export async function backupGalleryPhotos(): Promise<number> {
  const config = s3Config();
  if (!config) return 0;
  const db = getServerSupabase();
  const { data } = await db.from('gallery_photos').select('id, path').eq('approved', true).is('backed_up_at', null).limit(20);
  let count = 0;
  for (const photo of data ?? []) {
    try {
      const file = await db.storage.from('gallery').download(photo.path);
      if (file.error) throw file.error;
      await s3Put(config, `galerie/${photo.path}`, Buffer.from(await file.data.arrayBuffer()), 'image/jpeg');
      await db.from('gallery_photos').update({ backed_up_at: new Date().toISOString() }).eq('id', photo.id);
      count++;
    } catch (error) {
      console.error('[photo-backup]', error instanceof Error ? error.message : error);
      break;
    }
  }
  return count;
}
