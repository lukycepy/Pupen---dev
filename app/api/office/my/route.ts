import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import type { SiteModule } from '@/lib/content';
import { loadMemberProfile } from '@/lib/members-server';
import { ISSUED_COLUMNS, verifyUrl } from '@/lib/office-server';
import { getModuleAccess } from '@/lib/public-content';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Moje potvrzení a certifikáty (DOC-018) a dokumenty pro členy (DOC-007). */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if ((await getModuleAccess('office' as SiteModule)) !== 'ok') return jsonError('not_found', 404);
    const db = getServerSupabase();
    const member = (await loadMemberProfile(ctx.user.id)).is_member;
    const [issued, files] = await Promise.all([
      db.from('doc_issued').select(ISSUED_COLUMNS).eq('user_id', ctx.user.id).order('created_at', { ascending: false }),
      db.from('doc_files').select('id, title, folder, version').in('visibility', member ? ['public', 'members'] : ['public']).gt('version', 0).order('folder'),
    ]);
    if (issued.error) throw issued.error;
    if (files.error) throw files.error;
    return NextResponse.json(
      { issued: issued.data.map((d) => ({ ...d, verifyUrl: verifyUrl(d.code as string, d.lang as string) })), files: files.data },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'office/my');
  }
}
