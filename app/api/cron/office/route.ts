import { NextResponse } from 'next/server';
import { backupGalleryPhotos } from '@/lib/photo-backup';
import { backupIssuedPdfs } from '@/lib/pdf-backup';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { todayPrague } from '@/lib/calendar';
import { acquireCronLock, cronAuthorized, inBatches, recordCronRun } from '@/lib/cron';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Denně: 30 dní před koncem platnosti upozorní zodpovědnou osobu (DOC-023, DOC-045). */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const result = { reminded: 0 };
  try {
    const db = getServerSupabase();
    const limit = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const { data, error } = await db.from('doc_files').select('id, title, valid_until, responsible_id').not('responsible_id', 'is', null).not('valid_until', 'is', null).lte('valid_until', limit).is('reminded_on', null).limit(100);
    if (error) throw error;
    const t = (await getDictionary('cs')).officePage.pdf;
    await inBatches(data, 10, 1000, async (file) => {
      const profile = await db.from('profiles').select('email').eq('id', file.responsible_id).maybeSingle();
      if (!profile.data?.email) return;
      await sendMail({ to: [profile.data.email as string], subject: fmt(t.expirySubject, { title: file.title as string }), text: fmt(t.expiryText, { title: file.title as string, date: file.valid_until as string, url: `${getPublicBaseUrl()}/cs/admin?tab=office` }) });
      const marked = await db.from('doc_files').update({ reminded_on: todayPrague() }).eq('id', file.id);
      if (marked.error) throw marked.error;
      result.reminded++;
    });
    Object.assign(result, { backedUp: await backupIssuedPdfs(), photos: await backupGalleryPhotos() });
    await recordCronRun('office', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/office]', error instanceof Error ? error.message : error);
    await recordCronRun('office', false, result);
    return jsonError('server_error', 500);
  }
}
