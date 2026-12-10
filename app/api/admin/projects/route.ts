import { NextResponse } from 'next/server';
import { hasModulePermission, requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { loadPeople } from '@/lib/profiles/names';
import { PROJECT_MEMBER_ROLES, PROJECT_MEMBER_STATUSES, parseProjectInput, type ProjectMemberRow, type ProjectRow } from '@/lib/projects';
import { importStaffFromProject } from '@/lib/shifts/staff';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/projects – projekty, členové (se jmény a e-maily) a akce pro propojení. */
export async function GET(req: Request) {
  try {
    const { profile } = await requireModulePermission(req, 'projects', 'view');
    const supabase = getServerSupabase();
    const since = new Date(Date.now() - 180 * 24 * 3600_000).toISOString();
    const [projects, members, events] = await Promise.all([
      supabase.from('projects').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('project_members').select('*').order('created_at', { ascending: true }).limit(5000),
      supabase.from('events').select('id, title, date').gte('date', since).order('date', { ascending: true }).limit(300),
    ]);
    if (projects.error) throw projects.error;
    if (members.error) throw members.error;
    if (events.error) throw events.error;
    const memberRows = (members.data || []) as ProjectMemberRow[];
    const projectRows = (projects.data || []) as ProjectRow[];
    const people = await loadPeople(supabase, [...memberRows.map((m) => m.user_id), ...projectRows.map((p) => p.owner_id || '')]);
    return NextResponse.json({
      ok: true,
      canManageStaff: hasModulePermission(profile, 'shifts', 'edit'),
      projects: projectRows.map((p) => ({
        ...p,
        owner: p.owner_id ? people.get(p.owner_id) || null : null,
        members: memberRows.filter((m) => m.project_id === p.id).map((m) => ({ ...m, person: people.get(m.user_id) || null })),
      })),
      events: events.data || [],
    });
  } catch (e) {
    return routeError(e);
  }
}

/**
 * POST /api/admin/projects { action, ... }
 *   create {title, description, tags, status, event_id}
 *   update {id, ...pole}
 *   delete {id}
 *   member_decide {memberId, status?, role?}
 *   member_add {projectId, userId, role}
 *   grant_checkin {projectId, eventId?}  – schválení členové → tým akce s odbavením (RBAC shifts:edit)
 */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user, profile } = await requireModulePermission(req, 'projects', 'edit');
    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    const action = String(body.action || '');
    const supabase = getServerSupabase();
    const now = new Date().toISOString();
    const audit = (a: string, targetId: string, details?: unknown) => writeAdminAudit({ adminEmail: user.email, action: a, targetId, details });

    if (action === 'create') {
      const parsed = parseProjectInput(body, 'create');
      if (!parsed.ok) return badRequest(parsed.error);
      const ins = await supabase
        .from('projects')
        .insert([{ status: 'open', ...parsed.row, owner_id: parsed.row.owner_id ?? null, created_by_email: user.email || null }])
        .select('*')
        .single();
      if (ins.error) throw ins.error;
      if (ins.data.owner_id) {
        await supabase.from('project_members').upsert([{ project_id: ins.data.id, user_id: ins.data.owner_id, role: 'lead', status: 'approved', decided_at: now, decided_by_email: user.email }], { onConflict: 'project_id,user_id' });
      }
      await audit('PROJECT_CREATE', ins.data.id, { title: ins.data.title });
      return NextResponse.json({ ok: true, project: ins.data });
    }

    if (action === 'update') {
      if (!isUuid(body.id)) return badRequest('MISSING_ID');
      const parsed = parseProjectInput(body, 'update');
      if (!parsed.ok) return badRequest(parsed.error);
      const up = await supabase.from('projects').update({ ...parsed.row, updated_at: now }).eq('id', body.id).select('*').maybeSingle();
      if (up.error) throw up.error;
      if (!up.data) throw new Error('NOT_FOUND');
      if (parsed.row.owner_id) {
        await supabase.from('project_members').upsert([{ project_id: up.data.id, user_id: parsed.row.owner_id, role: 'lead', status: 'approved', decided_at: now, decided_by_email: user.email, updated_at: now }], { onConflict: 'project_id,user_id' });
      }
      await audit('PROJECT_UPDATE', up.data.id, parsed.row);
      return NextResponse.json({ ok: true, project: up.data });
    }

    if (action === 'delete') {
      if (!isUuid(body.id)) return badRequest('MISSING_ID');
      const del = await supabase.from('projects').delete().eq('id', body.id).select('id, title');
      if (del.error) throw del.error;
      if (!del.data?.length) throw new Error('NOT_FOUND');
      await audit('PROJECT_DELETE', String(body.id), { title: del.data[0].title });
      return NextResponse.json({ ok: true });
    }

    if (action === 'member_decide') {
      if (!isUuid(body.memberId)) return badRequest('MISSING_ID');
      const patch: Record<string, unknown> = { updated_at: now };
      if (body.status !== undefined) {
        if (!(PROJECT_MEMBER_STATUSES as readonly string[]).includes(String(body.status))) return badRequest('INVALID_STATUS');
        patch.status = String(body.status);
        patch.decided_at = now;
        patch.decided_by_email = user.email || null;
      }
      if (body.role !== undefined) {
        if (!(PROJECT_MEMBER_ROLES as readonly string[]).includes(String(body.role))) return badRequest('INVALID_ROLE');
        patch.role = String(body.role);
      }
      const up = await supabase.from('project_members').update(patch).eq('id', body.memberId).select('*').maybeSingle();
      if (up.error) throw up.error;
      if (!up.data) throw new Error('NOT_FOUND');
      await audit('PROJECT_MEMBER_DECIDE', up.data.project_id, { memberId: up.data.id, userId: up.data.user_id, ...patch });
      return NextResponse.json({ ok: true, member: up.data });
    }

    if (action === 'member_add') {
      if (!isUuid(body.projectId) || !isUuid(body.userId)) return badRequest('MISSING_ID');
      const role = (PROJECT_MEMBER_ROLES as readonly string[]).includes(String(body.role)) ? String(body.role) : 'member';
      const up = await supabase
        .from('project_members')
        .upsert([{ project_id: body.projectId, user_id: body.userId, role, status: 'approved', decided_at: now, decided_by_email: user.email, updated_at: now }], { onConflict: 'project_id,user_id' })
        .select('*')
        .single();
      if (up.error) throw up.error;
      await audit('PROJECT_MEMBER_ADD', String(body.projectId), { userId: body.userId, role });
      return NextResponse.json({ ok: true, member: up.data });
    }

    if (action === 'grant_checkin') {
      if (!hasModulePermission(profile, 'shifts', 'edit')) throw new Error('Forbidden');
      if (!isUuid(body.projectId)) return badRequest('MISSING_ID');
      const pr = await supabase.from('projects').select('id, event_id, title').eq('id', body.projectId).maybeSingle();
      if (pr.error) throw pr.error;
      if (!pr.data) throw new Error('NOT_FOUND');
      const eventId = isUuid(body.eventId) ? body.eventId : pr.data.event_id;
      if (!eventId) return badRequest('PROJECT_NO_EVENT');
      const result = await importStaffFromProject(supabase, { eventId, projectId: pr.data.id, actorEmail: user.email || null });
      await audit('EVENT_STAFF_IMPORT_PROJECT', eventId, { projectId: pr.data.id, ...result });
      return NextResponse.json({ ok: true, ...result });
    }

    return badRequest('UNKNOWN_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
