import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireMember } from '@/lib/server-auth';
import { routeError } from '@/lib/http/route-error';
import { loadPeople, publicPerson } from '@/lib/profiles/names';
import type { ProjectMemberRow, ProjectRow } from '@/lib/projects';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/list – projekty pro členskou sekci (tabulky projects / project_members).
 * Archivované se nevrací; tým (jména) vidí jen schválení členové projektu.
 */
export async function GET(req: Request) {
  try {
    const { user } = await requireMember(req);
    const supabase = getServerSupabase();
    const res = await supabase
      .from('projects')
      .select('id, created_at, updated_at, title, description, tags, status, owner_id, event_id')
      .neq('status', 'archived')
      .order('created_at', { ascending: false })
      .limit(200);
    if (res.error) throw res.error;
    const projects = (res.data || []) as ProjectRow[];
    const ids = projects.map((p) => p.id);

    const [members, events] = await Promise.all([
      ids.length
        ? supabase.from('project_members').select('id, project_id, user_id, role, status, created_at').in('project_id', ids).in('status', ['approved', 'pending'])
        : Promise.resolve({ data: [], error: null }),
      (() => {
        const evIds = Array.from(new Set(projects.map((p) => p.event_id).filter(Boolean))) as string[];
        return evIds.length ? supabase.from('events').select('id, title, title_en, date').in('id', evIds) : Promise.resolve({ data: [], error: null });
      })(),
    ]);
    if (members.error) throw members.error;
    if (events.error) throw events.error;

    const rows = (members.data || []) as Array<Pick<ProjectMemberRow, 'id' | 'project_id' | 'user_id' | 'role' | 'status' | 'created_at'>>;
    // Vlastní žádosti i ve stavu rejected/left (aby člen viděl výsledek).
    const mine = await supabase.from('project_members').select('project_id, role, status, created_at').eq('user_id', user.id);
    if (mine.error) throw mine.error;
    const myBy = new Map((mine.data || []).map((m) => [String(m.project_id), m]));

    const people = await loadPeople(supabase, [...rows.filter((r) => r.status === 'approved').map((r) => r.user_id), ...projects.map((p) => p.owner_id || '')]);
    const eventBy = new Map(((events.data || []) as Array<{ id: string; title: string; title_en: string | null; date: string | null }>).map((e) => [e.id, e]));

    const out = projects.map((p) => {
      const team = rows.filter((r) => r.project_id === p.id && r.status === 'approved');
      const my = myBy.get(p.id) || null;
      const iAmIn = my?.status === 'approved';
      return {
        id: p.id,
        created_at: p.created_at,
        title: p.title,
        description: p.description,
        tags: p.tags || [],
        status: p.status,
        owner: publicPerson(people, p.owner_id),
        event: p.event_id ? eventBy.get(p.event_id) || null : null,
        member_count: team.length,
        pending_count: iAmIn ? rows.filter((r) => r.project_id === p.id && r.status === 'pending').length : undefined,
        team: iAmIn ? team.map((m) => ({ ...publicPerson(people, m.user_id), role: m.role })) : [],
        my: my ? { status: my.status, role: my.role } : null,
      };
    });
    return NextResponse.json({ ok: true, projects: out });
  } catch (e) {
    return routeError(e);
  }
}
