import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { ARCHIVE_CATEGORIES, ARCHIVE_VISIBILITIES } from '@/lib/ops/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'archive_docs', 'view');
    const r = await getServerSupabase().from('archive_documents').select('*').order('year', { ascending: false }).order('title').limit(1000);
    if (r.error) throw r.error;
    return NextResponse.json({ ok: true, documents: r.data || [] });
  } catch (e) {
    return routeError(e);
  }
}

export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'archive_docs', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, any>;
    const sb = getServerSupabase();
    const action = String(b.action || '');
    const id = isUuid(b.id) ? b.id : null;
    const audit = () => writeAdminAudit({ adminEmail: user.email, action: `ARCHIVE_DOCS:${action}`, targetId: id || '' });
    if (action === 'delete') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from('archive_documents').delete().eq('id', id);
      if (r.error) throw r.error;
    } else if (action === 'save') {
      const title = String(b.title ?? '').trim().slice(0, 200);
      const url = String(b.file_url ?? '').trim().slice(0, 1000);
      const year = Math.trunc(Number(b.year));
      if (!title || !/^(https?:\/\/|\/)/i.test(url) || !(year >= 1990 && year <= 2100)
        || !(ARCHIVE_CATEGORIES as readonly string[]).includes(String(b.category)) || !(ARCHIVE_VISIBILITIES as readonly string[]).includes(String(b.visibility))) return badRequest('INVALID_INPUT');
      const row = { title, file_url: url, year, category: b.category, visibility: b.visibility, description: String(b.description ?? '').trim().slice(0, 600) || null };
      const r = id ? await sb.from('archive_documents').update(row).eq('id', id) : await sb.from('archive_documents').insert(row);
      if (r.error) throw r.error;
    } else return badRequest('INVALID_ACTION');
    await audit();
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
