import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'tutoring', 'view');
    const res = await getServerSupabase().from('tutoring_offers').select('*').order('created_at', { ascending: false }).limit(500);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, rows: res.data || [] });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action:'moderate', id, status } | { action:'delete', id } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'tutoring', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isUuid(b.id)) return badRequest('INVALID_INPUT');
    const supabase = getServerSupabase();
    if (b.action === 'delete') {
      const del = await supabase.from('tutoring_offers').delete().eq('id', b.id);
      if (del.error) throw del.error;
      await writeAdminAudit({ adminEmail: user.email, action: 'TUTORING:delete', targetId: b.id });
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'moderate') {
      const status = b.status === 'approved' || b.status === 'rejected' || b.status === 'pending' ? b.status : null;
      if (!status) return badRequest('INVALID_INPUT');
      const up = await supabase
        .from('tutoring_offers')
        .update({ status, moderated_by_email: user.email || null, moderated_at: new Date().toISOString() })
        .eq('id', b.id);
      if (up.error) throw up.error;
      await writeAdminAudit({ adminEmail: user.email, action: `TUTORING:${status}`, targetId: b.id });
      return NextResponse.json({ ok: true });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
