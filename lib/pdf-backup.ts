import { downloadFile } from '@/lib/office-server';
import { s3Config, s3Put } from '@/lib/s3';
import { getServerSupabase } from '@/lib/supabase-server';

/** Vystavená PDF bez zálohy zkopíruje do externího úložiště; bez S3_* nedělá nic. Chyba běh neshodí. */
export async function backupIssuedPdfs(): Promise<number> {
  const config = s3Config();
  if (!config) return 0;
  const db = getServerSupabase();
  const { data } = await db.from('doc_issued').select('id, path, number').is('backed_up_at', null).limit(50);
  let count = 0;
  for (const doc of data ?? []) {
    try {
      await s3Put(config, `dokumenty/${doc.path}`, await downloadFile(doc.path), 'application/pdf');
      await db.from('doc_issued').update({ backed_up_at: new Date().toISOString() }).eq('id', doc.id);
      count++;
    } catch (error) {
      console.error('[pdf-backup]', error instanceof Error ? error.message : error);
      break;
    }
  }
  return count;
}
