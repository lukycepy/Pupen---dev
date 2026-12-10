import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { loadPeople } from '@/lib/profiles/names';
import { ASSIGNMENT_STATUSES, parseShiftInput, syncShiftStaffAfterChange, type ShiftRow } from '@/lib/shifts';
import { addStaffMember, importStaffFromProject, importStaffFromShifts } from '@/lib/shifts/staff';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AssignmentRow = { id: string; shift_id: string; user_id: string; status: string; created_at: string; assigned_by_email: string | null; note: string | null };
type SwapRow = { id: string; assignment_id: string; shift_id: string; from_user_id: string; to_user_id: string | null; note: string | null; status: string; created_at: string };
type StaffRow = { id: string; event_id: string; user_id: string; role: string; can_check_in: boolean; source: string; source_id: string | null; created_at: string; added_by_email: string | null };

/**
 * GET /api/admin/shifts            – akce (posledních 60 dní + budoucí) s počty směn a týmu
 * GET /api/admin/shifts?eventId=…  – detail: směny s přiřazenými, otevřené nabídky burzy, tým akce, projekty
 */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'shifts', 'view');
    const supabase = getServerSupabase();
    const eventId = new URL(req.url).searchParams.get('eventId');

    if (!eventId) {
      const since = new Date(Date.now() - 60 * 24 * 3600_000).toISOString();
      const ev = await supabase.from('events').select('id, title, date').gte('date', since).order('date', { ascending: true }).limit(300);
      if (ev.error) throw ev.error;
      const ids = (ev.data || []).map((e) => e.id);
      const [shifts, staff] = ids.length
        ? await Promise.all([
            supabase.from('event_shifts').select('event_id').in('event_id', ids),
            supabase.from('event_staff').select('event_id').in('event_id', ids),
          ])
        : [{ data: [], error: null }, { data: [], error: null }];
      if (shifts.error) throw shifts.error;
      if (staff.error) throw staff.error;
      const count = (rows: Array<{ event_id: string }> | null, id: string) => (rows || []).filter((r) => r.event_id === id).length;
      return NextResponse.json({
        ok: true,
        events: (ev.data || []).map((e) => ({ ...e, shift_count: count(shifts.data, e.id), staff_count: count(staff.data, e.id) })),
      });
    }

    if (!isUuid(eventId)) return badRequest('INVALID_EVENT');
    const [event, shifts, staff, projects] = await Promise.all([
      supabase.from('events').select('id, title, date, end_date, location').eq('id', eventId).maybeSingle(),
      supabase.from('event_shifts').select('*').eq('event_id', eventId).order('starts_at', { ascending: true }),
      supabase.from('event_staff').select('*').eq('event_id', eventId).order('created_at', { ascending: true }),
      supabase.from('projects').select('id, title, status, event_id').neq('status', 'archived').order('created_at', { ascending: false }).limit(300),
    ]);
    for (const r of [event, shifts, staff, projects]) if (r.error) throw r.error;
    if (!event.data) throw new Error('NOT_FOUND');
    const shiftRows = (shifts.data || []) as ShiftRow[];
    const shiftIds = shiftRows.map((s) => s.id);
    const [assignments, swaps] = shiftIds.length
      ? await Promise.all([
          supabase.from('event_shift_assignments').select('*').in('shift_id', shiftIds).order('created_at', { ascending: true }),
          supabase.from('event_shift_swaps').select('*').in('shift_id', shiftIds).eq('status', 'open'),
        ])
      : [{ data: [], error: null }, { data: [], error: null }];
    if (assignments.error) throw assignments.error;
    if (swaps.error) throw swaps.error;
    const aRows = (assignments.data || []) as AssignmentRow[];
    const sRows = (swaps.data || []) as SwapRow[];
    const staffRows = (staff.data || []) as StaffRow[];
    const people = await loadPeople(supabase, [...aRows.map((a) => a.user_id), ...staffRows.map((s) => s.user_id), ...sRows.map((s) => s.to_user_id || '')]);

    const projectCounts = new Map<string, number>();
    const projectIds = (projects.data || []).map((p) => p.id);
    if (projectIds.length) {
      const pm = await supabase.from('project_members').select('project_id').in('project_id', projectIds).eq('status', 'approved');
      if (pm.error) throw pm.error;
      for (const r of pm.data || []) projectCounts.set(r.project_id, (projectCounts.get(r.project_id) || 0) + 1);
    }

    return NextResponse.json({
      ok: true,
      event: event.data,
      shifts: shiftRows.map((s) => {
        const list = aRows.filter((a) => a.shift_id === s.id);
        return {
          ...s,
          taken: list.filter((a) => a.status === 'assigned' || a.status === 'completed').length,
          assignments: list.map((a) => ({
            ...a,
            person: people.get(a.user_id) || null,
            swap: sRows.find((w) => w.assignment_id === a.id) ? { ...sRows.find((w) => w.assignment_id === a.id)!, to_person: people.get(sRows.find((w) => w.assignment_id === a.id)!.to_user_id || '') || null } : null,
          })),
        };
      }),
      staff: staffRows.map((s) => ({ ...s, person: people.get(s.user_id) || null })),
      projects: (projects.data || []).map((p) => ({ ...p, approved_count: projectCounts.get(p.id) || 0 })),
    });
  } catch (e) {
    return routeError(e);
  }
}

/**
 * POST /api/admin/shifts { action, ... }
 *   shift_create / shift_update {id} / shift_delete {id}
 *   assign {shiftId, userId, ignoreCapacity?}
 *   assignment_status {assignmentId, status}
 *   swap_cancel {swapId}
 *   staff_add {eventId, userId, role, canCheckIn} / staff_update {id, role?, can_check_in?} / staff_remove {id}
 *   staff_import_project {eventId, projectId} / staff_import_shifts {eventId, shiftId?}
 */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'shifts', 'edit');
    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    const action = String(body.action || '');
    const supabase = getServerSupabase();
    const actor = user.email || null;
    const now = new Date().toISOString();
    const audit = (a: string, targetId: string, details?: unknown) => writeAdminAudit({ adminEmail: actor, action: a, targetId, details });

    switch (action) {
      case 'shift_create': {
        const parsed = parseShiftInput(body, 'create');
        if (!parsed.ok) return badRequest(parsed.error);
        const ins = await supabase.from('event_shifts').insert([{ ...parsed.row, created_by_email: actor }]).select('*').single();
        if (ins.error) throw ins.error;
        await audit('SHIFT_CREATE', ins.data.event_id, { shiftId: ins.data.id, title: ins.data.title });
        return NextResponse.json({ ok: true, shift: ins.data });
      }
      case 'shift_update': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const parsed = parseShiftInput(body, 'update');
        if (!parsed.ok) return badRequest(parsed.error);
        const up = await supabase.from('event_shifts').update({ ...parsed.row, updated_at: now }).eq('id', body.id).select('*').maybeSingle();
        if (up.error) throw up.error;
        if (!up.data) throw new Error('NOT_FOUND');
        await audit('SHIFT_UPDATE', up.data.event_id, { shiftId: up.data.id, ...parsed.row });
        return NextResponse.json({ ok: true, shift: up.data });
      }
      case 'shift_delete': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const del = await supabase.from('event_shifts').delete().eq('id', body.id).select('id, event_id, title');
        if (del.error) throw del.error;
        if (!del.data?.length) throw new Error('NOT_FOUND');
        await audit('SHIFT_DELETE', del.data[0].event_id, { shiftId: body.id, title: del.data[0].title });
        return NextResponse.json({ ok: true });
      }
      case 'assign': {
        if (!isUuid(body.shiftId) || !isUuid(body.userId)) return badRequest('MISSING_ID');
        const rpc = await supabase.rpc('event_shift_signup', {
          p_shift_id: body.shiftId,
          p_user_id: body.userId,
          p_assigned_by: actor,
          p_ignore_capacity: body.ignoreCapacity === true,
        });
        if (rpc.error) throw rpc.error;
        await audit('SHIFT_ASSIGN', String(body.shiftId), { userId: body.userId, assignmentId: rpc.data });
        return NextResponse.json({ ok: true, id: rpc.data });
      }
      case 'assignment_status': {
        if (!isUuid(body.assignmentId)) return badRequest('MISSING_ID');
        const status = String(body.status);
        if (!(ASSIGNMENT_STATUSES as readonly string[]).includes(status)) return badRequest('INVALID_STATUS');
        const up = await supabase
          .from('event_shift_assignments')
          .update({ status, updated_at: now })
          .eq('id', body.assignmentId)
          .select('id, shift_id, user_id, event_shifts(event_id)')
          .maybeSingle();
        if (up.error) throw up.error;
        if (!up.data) throw new Error('NOT_FOUND');
        if (status === 'cancelled' || status === 'transferred') {
          await supabase.from('event_shift_swaps').update({ status: 'cancelled', resolved_at: now }).eq('assignment_id', up.data.id).eq('status', 'open');
          const sh = up.data.event_shifts as unknown as { event_id: string } | null;
          if (sh?.event_id) await syncShiftStaffAfterChange(supabase, { eventId: sh.event_id, fromUserId: up.data.user_id, actorEmail: actor });
        }
        await audit('SHIFT_ASSIGNMENT_STATUS', up.data.shift_id, { assignmentId: up.data.id, status });
        return NextResponse.json({ ok: true });
      }
      case 'swap_cancel': {
        if (!isUuid(body.swapId)) return badRequest('MISSING_ID');
        const up = await supabase.from('event_shift_swaps').update({ status: 'cancelled', resolved_at: now }).eq('id', body.swapId).eq('status', 'open').select('id');
        if (up.error) throw up.error;
        if (!up.data?.length) throw new Error('SWAP_NOT_OPEN');
        await audit('SHIFT_SWAP_CANCEL', String(body.swapId));
        return NextResponse.json({ ok: true });
      }
      case 'staff_add': {
        if (!isUuid(body.eventId) || !isUuid(body.userId)) return badRequest('MISSING_ID');
        const res = await addStaffMember(supabase, {
          eventId: body.eventId,
          userId: body.userId,
          role: body.role === 'organizer' ? 'organizer' : 'volunteer',
          canCheckIn: body.canCheckIn !== false,
          actorEmail: actor,
        });
        await audit('EVENT_STAFF_ADD', String(body.eventId), { userId: body.userId, role: body.role, canCheckIn: body.canCheckIn !== false });
        return NextResponse.json({ ok: true, ...res });
      }
      case 'staff_update': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const patch: Record<string, unknown> = {};
        if (body.role !== undefined) patch.role = body.role === 'organizer' ? 'organizer' : 'volunteer';
        if (body.can_check_in !== undefined) patch.can_check_in = body.can_check_in === true;
        const up = await supabase.from('event_staff').update(patch).eq('id', body.id).select('id, event_id, user_id').maybeSingle();
        if (up.error) throw up.error;
        if (!up.data) throw new Error('NOT_FOUND');
        await audit('EVENT_STAFF_UPDATE', up.data.event_id, { staffId: up.data.id, userId: up.data.user_id, ...patch });
        return NextResponse.json({ ok: true });
      }
      case 'staff_remove': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const del = await supabase.from('event_staff').delete().eq('id', body.id).select('id, event_id, user_id');
        if (del.error) throw del.error;
        if (!del.data?.length) throw new Error('NOT_FOUND');
        await audit('EVENT_STAFF_REMOVE', del.data[0].event_id, { userId: del.data[0].user_id });
        return NextResponse.json({ ok: true });
      }
      case 'staff_import_project': {
        if (!isUuid(body.eventId) || !isUuid(body.projectId)) return badRequest('MISSING_ID');
        const res = await importStaffFromProject(supabase, { eventId: body.eventId, projectId: body.projectId, actorEmail: actor });
        await audit('EVENT_STAFF_IMPORT_PROJECT', String(body.eventId), { projectId: body.projectId, ...res });
        return NextResponse.json({ ok: true, ...res });
      }
      case 'staff_import_shifts': {
        if (!isUuid(body.eventId)) return badRequest('MISSING_ID');
        const shiftId = isUuid(body.shiftId) ? body.shiftId : null;
        const res = await importStaffFromShifts(supabase, { eventId: body.eventId, shiftId, actorEmail: actor });
        await audit('EVENT_STAFF_IMPORT_SHIFTS', String(body.eventId), { shiftId, ...res });
        return NextResponse.json({ ok: true, ...res });
      }
      default:
        return badRequest('UNKNOWN_ACTION');
    }
  } catch (e) {
    return routeError(e);
  }
}
