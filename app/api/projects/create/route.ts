import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireMember } from '@/lib/server-auth';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { badRequest, routeError } from '@/lib/http/route-error';
import { rateLimit } from '@/lib/rate-limit';
import { parseProjectInput } from '@/lib/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/projects/create – člen založí projekt; stane se jeho schváleným vedoucím. */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireMember(req);
    const rl = await rateLimit({ bucket: 'projects_create', key: user.id, windowMs: 3600_000, max: 10 });
    if (!rl.ok) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429 });

    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    const parsed = parseProjectInput({ title: body.title, description: body.description, tags: body.tags }, 'create');
    if (!parsed.ok) return badRequest(parsed.error);

    const supabase = getServerSupabase();
    const ins = await supabase
      .from('projects')
      .insert([{ ...parsed.row, status: 'open', owner_id: user.id, created_by_email: user.email || null }])
      .select('id')
      .single();
    if (ins.error) throw ins.error;
    const lead = await supabase
      .from('project_members')
      .insert([{ project_id: ins.data.id, user_id: user.id, role: 'lead', status: 'approved', decided_at: new Date().toISOString() }]);
    if (lead.error) throw lead.error;
    return NextResponse.json({ ok: true, id: ins.data.id });
  } catch (e) {
    return routeError(e);
  }
}
