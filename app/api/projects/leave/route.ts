import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireMember } from '@/lib/server-auth';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/projects/leave { projectId } – zrušení žádosti / odchod z týmu projektu. */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireMember(req);
    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    if (!isUuid(body.projectId)) return badRequest('MISSING_PROJECT');
    const supabase = getServerSupabase();
    const res = await supabase
      .from('project_members')
      .update({ status: 'left', updated_at: new Date().toISOString() })
      .eq('project_id', body.projectId)
      .eq('user_id', user.id)
      .in('status', ['pending', 'approved'])
      .select('id');
    if (res.error) throw res.error;
    if (!res.data?.length) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
