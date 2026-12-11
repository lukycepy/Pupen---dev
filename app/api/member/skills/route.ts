import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { routeError } from '@/lib/http/route-error';
import { normalizeSkills, SKILL_PRESETS } from '@/lib/gamification/points';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { user } = await requireMember(req);
    const res = await getServerSupabase().from('member_skills').select('skills').eq('user_id', user.id).maybeSingle();
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, skills: res.data?.skills || [], presets: SKILL_PRESETS });
  } catch (e) {
    return routeError(e);
  }
}

export async function PUT(req: Request) {
  try {
    const { user } = await requireMember(req);
    const ro = await readOnlyGuardResponse(req);
    if (ro) return ro;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const skills = normalizeSkills(body.skills);
    const res = await getServerSupabase().from('member_skills').upsert({ user_id: user.id, skills, updated_at: new Date().toISOString() });
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, skills });
  } catch (e) {
    return routeError(e);
  }
}
