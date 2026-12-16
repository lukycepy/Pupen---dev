import { authErrorResponse, jsonError, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { downloadFile, logAccess, pdfResponse } from '@/lib/office-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Stažení verze dokumentu nebo vystaveného PDF správcem; vše se zapisuje do auditu (DOC-039). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'office', 'view');
    const q = new URL(req.url).searchParams;
    const db = getServerSupabase();
    const issued = q.get('issued');
    const file = q.get('file');
    if (issued && uuidSchema.safeParse(issued).success) {
      const { data } = await db.from('doc_issued').select('path, number').eq('id', issued).maybeSingle();
      if (!data?.path) return jsonError('not_found', 404);
      await logAccess({ issued_id: issued, user_id: ctx.user.id, via: 'admin' });
      return pdfResponse(await downloadFile(data.path as string), `${data.number}.pdf`);
    }
    if (file && uuidSchema.safeParse(file).success) {
      const { data } = await db.from('doc_versions').select('path, filename').eq('file_id', file).eq('version', Number(q.get('version')) || 0).maybeSingle();
      if (!data) return jsonError('not_found', 404);
      await logAccess({ file_id: file, user_id: ctx.user.id, via: 'admin' });
      return pdfResponse(await downloadFile(data.path as string), data.filename as string, 'application/octet-stream');
    }
    return jsonError('invalid_input', 400);
  } catch (error) {
    return authErrorResponse(error, 'admin/office/file');
  }
}
