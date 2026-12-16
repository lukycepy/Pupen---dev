import { jsonError, requireUser } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import type { SiteModule } from '@/lib/content';
import { loadMemberProfile } from '@/lib/members-server';
import { downloadFile, logAccess, pdfResponse, shareHash } from '@/lib/office-server';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Stažení bez admin oprávnění: ?token= časově omezený odkaz (DOC-024), ?file= veřejný nebo členský dokument,
 * ?issued= vlastní potvrzení přihlášeného.
 */
export async function GET(req: Request) {
  if (!rateLimit(`office-dl:${getClientIp(req.headers) ?? 'unknown'}`, 30, 60_000).ok) return jsonError('rate_limited', 429);
  const q = new URL(req.url).searchParams;
  const db = getServerSupabase();
  const serve = async (fileId: string, via: 'share' | 'public' | 'member', userId?: string) => {
    const { data: file } = await db.from('doc_files').select('version').eq('id', fileId).maybeSingle();
    const { data } = await db.from('doc_versions').select('path, filename').eq('file_id', fileId).eq('version', Number(file?.version ?? 0)).maybeSingle();
    if (!data) return jsonError('not_found', 404);
    await logAccess({ file_id: fileId, user_id: userId, via });
    return pdfResponse(await downloadFile(data.path as string), data.filename as string, 'application/octet-stream');
  };
  try {
    const token = q.get('token');
    if (token) {
      // Sdílený odkaz platí i při skrytém modulu: vytvořil ho správce pro konkrétní osobu.
      const { data } = await db.from('doc_shares').select('file_id').eq('token_hash', shareHash(token)).gt('expires_at', new Date().toISOString()).maybeSingle();
      return data ? serve(data.file_id as string, 'share') : jsonError('not_found', 404);
    }
    if ((await getModuleAccess('office' as SiteModule)) !== 'ok') return jsonError('not_found', 404);
    const fileId = q.get('file') ?? '';
    const issued = q.get('issued') ?? '';
    if (uuidSchema.safeParse(fileId).success) {
      const { data } = await db.from('doc_files').select('visibility').eq('id', fileId).maybeSingle();
      if (data?.visibility === 'public') return serve(fileId, 'public');
      const ctx = await requireUser(req).catch(() => null);
      if (!ctx || data?.visibility !== 'members' || !(await loadMemberProfile(ctx.user.id)).is_member) return jsonError('not_found', 404);
      return serve(fileId, 'member', ctx.user.id);
    }
    const ctx = await requireUser(req).catch(() => null);
    if (!ctx) return jsonError('unauthorized', 401);
    if (!uuidSchema.safeParse(issued).success) return jsonError('not_found', 404);
    const { data } = await db.from('doc_issued').select('path, number').eq('id', issued).eq('user_id', ctx.user.id).is('revoked_at', null).maybeSingle();
    if (!data?.path) return jsonError('not_found', 404);
    await logAccess({ issued_id: issued, user_id: ctx.user.id, via: 'member' });
    return pdfResponse(await downloadFile(data.path as string), `${data.number}.pdf`);
  } catch (error) {
    console.error('[office/download]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
