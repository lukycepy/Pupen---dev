import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireMember } from '@/lib/server-auth';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { PROJECT_JOINABLE, type ProjectStatus } from '@/lib/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/projects/join { projectId, message? } – žádost o zapojení (project_members, stav pending). */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireMember(req);
    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    const projectId = body.projectId;
    if (!isUuid(projectId)) return badRequest('MISSING_PROJECT');
    const message = body.message ? String(body.message).trim().slice(0, 1000) : null;

    const supabase = getServerSupabase();
    const pr = await supabase.from('projects').select('id, status').eq('id', projectId).maybeSingle();
    if (pr.error) throw pr.error;
    if (!pr.data) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    if (!PROJECT_JOINABLE.includes(pr.data.status as ProjectStatus)) return badRequest('PROJECT_NOT_OPEN');

    const existing = await supabase.from('project_members').select('id, status').eq('project_id', projectId).eq('user_id', user.id).maybeSingle();
    if (existing.error) throw existing.error;
    if (existing.data?.status === 'approved') throw new Error('ALREADY_MEMBER');
    if (existing.data?.status === 'pending') throw new Error('ALREADY_PENDING');

    const now = new Date().toISOString();
    const res = existing.data
      ? await supabase
          .from('project_members')
          .update({ status: 'pending', role: 'member', message, decided_at: null, decided_by_email: null, updated_at: now })
          .eq('id', existing.data.id)
      : await supabase.from('project_members').insert([{ project_id: projectId, user_id: user.id, status: 'pending', message }]);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
