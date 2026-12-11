import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { routeError } from '@/lib/http/route-error';
import { loadPeople } from '@/lib/profiles/names';
import { SKILL_PRESETS } from '@/lib/gamification/points';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?skill=IT&skill=Grafika – členové s libovolnou z vybraných dovedností (bez filtru všichni s nějakou dovedností). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'skills', 'view');
    const supabase = getServerSupabase();
    const wanted = new URL(req.url).searchParams.getAll('skill').map((s) => s.trim()).filter(Boolean);
    let q = supabase.from('member_skills').select('user_id, skills, updated_at').limit(2000);
    if (wanted.length) q = q.overlaps('skills', wanted);
    const res = await q;
    if (res.error) throw res.error;
    const rows = (res.data || []).filter((r) => (r.skills || []).length > 0);
    const people = await loadPeople(supabase, rows.map((r) => r.user_id));
    const counts: Record<string, number> = {};
    for (const r of rows) for (const s of r.skills as string[]) counts[s] = (counts[s] || 0) + 1;
    return NextResponse.json({
      ok: true,
      presets: SKILL_PRESETS,
      counts,
      members: rows
        .map((r) => ({ id: r.user_id, name: people.get(r.user_id)?.name || '—', email: people.get(r.user_id)?.email || null, skills: r.skills }))
        .sort((a, b) => a.name.localeCompare(b.name, 'cs')),
    });
  } catch (e) {
    return routeError(e);
  }
}
