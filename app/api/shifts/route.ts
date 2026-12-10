import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { loadPeople, publicPerson } from '@/lib/profiles/names';
import { listCheckInEvents } from '@/lib/events/checkin-access';
import { SELF_CANCEL_HOURS, syncShiftStaffAfterChange, type ShiftRow } from '@/lib/shifts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AssignmentRow = { id: string; shift_id: string; user_id: string; status: string };
type SwapRow = { id: string; assignment_id: string; shift_id: string; from_user_id: string; to_user_id: string | null; note: string | null; status: string; created_at: string };

/**
 * GET /api/shifts – směny u nadcházejících akcí (obsazenost, kdo je přihlášen), moje směny,
 * otevřená burza směn a akce, které smím odbavovat (QR check-in bez admin práv).
 */
export async function GET(req: Request) {
  try {
    const { user } = await requireMember(req);
    const supabase = getServerSupabase();
    const now = new Date().toISOString();

    const shiftsRes = await supabase
      .from('event_shifts')
      .select('id, event_id, project_id, title, description, starts_at, ends_at, capacity, role, grants_check_in, self_signup, events!inner(id, title, title_en, date, location, is_member_only)')
      .gte('ends_at', now)
      .order('starts_at', { ascending: true })
      .limit(300);
    if (shiftsRes.error) throw shiftsRes.error;
    const shifts = (shiftsRes.data || []) as unknown as Array<ShiftRow & { events: { id: string; title: string; title_en: string | null; date: string | null; location: string | null } }>;
    const ids = shifts.map((s) => s.id);

    const [assignments, swaps, checkInEvents] = await Promise.all([
      ids.length
        ? supabase.from('event_shift_assignments').select('id, shift_id, user_id, status').in('shift_id', ids).in('status', ['assigned', 'completed'])
        : Promise.resolve({ data: [], error: null }),
      ids.length ? supabase.from('event_shift_swaps').select('*').in('shift_id', ids).eq('status', 'open') : Promise.resolve({ data: [], error: null }),
      listCheckInEvents(user.id),
    ]);
    if (assignments.error) throw assignments.error;
    if (swaps.error) throw swaps.error;
    const aRows = (assignments.data || []) as AssignmentRow[];
    const sRows = ((swaps.data || []) as SwapRow[]).filter((w) => w.from_user_id === user.id || !w.to_user_id || w.to_user_id === user.id);
    const people = await loadPeople(supabase, [...aRows.map((a) => a.user_id), ...sRows.map((w) => w.from_user_id), ...sRows.map((w) => w.to_user_id || '')]);

    const out = shifts.map((s) => {
      const list = aRows.filter((a) => a.shift_id === s.id);
      const mine = list.find((a) => a.user_id === user.id) || null;
      const mySwap = mine ? sRows.find((w) => w.assignment_id === mine.id) || null : null;
      return {
        id: s.id,
        title: s.title,
        description: s.description,
        starts_at: s.starts_at,
        ends_at: s.ends_at,
        capacity: s.capacity,
        role: s.role,
        grants_check_in: s.grants_check_in,
        self_signup: s.self_signup,
        event: s.events,
        taken: list.length,
        people: list.map((a) => publicPerson(people, a.user_id)),
        my_assignment: mine ? { id: mine.id, status: mine.status, swap: mySwap ? { id: mySwap.id, note: mySwap.note, to: publicPerson(people, mySwap.to_user_id) } : null } : null,
        can_cancel: !!mine && new Date(s.starts_at).getTime() - Date.now() > SELF_CANCEL_HOURS * 3600_000,
      };
    });

    const exchange = sRows
      .filter((w) => w.from_user_id !== user.id)
      .map((w) => {
        const s = out.find((x) => x.id === w.shift_id);
        return s
          ? { id: w.id, note: w.note, created_at: w.created_at, from: publicPerson(people, w.from_user_id), directed: !!w.to_user_id, already_on_shift: !!s.my_assignment, shift: { id: s.id, title: s.title, starts_at: s.starts_at, ends_at: s.ends_at, event: s.event } }
          : null;
      })
      .filter(Boolean);

    return NextResponse.json({ ok: true, shifts: out, exchange, checkInEvents, selfCancelHours: SELF_CANCEL_HOURS });
  } catch (e) {
    return routeError(e);
  }
}

/**
 * POST /api/shifts { action, ... }
 *   signup {shiftId} · cancel {assignmentId} · offer {assignmentId, note?, toUserId?} · withdraw {swapId} · accept {swapId}
 */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireMember(req);
    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    const action = String(body.action || '');
    const supabase = getServerSupabase();
    const now = new Date().toISOString();

    const loadOwnAssignment = async (id: unknown) => {
      if (!isUuid(id)) throw new Error('NOT_FOUND');
      const res = await supabase
        .from('event_shift_assignments')
        .select('id, user_id, status, shift_id, event_shifts!inner(event_id, starts_at, ends_at)')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (res.error) throw res.error;
      if (!res.data || res.data.status !== 'assigned') throw new Error('NOT_FOUND');
      const sh = (Array.isArray(res.data.event_shifts) ? res.data.event_shifts[0] : res.data.event_shifts) as { event_id: string; starts_at: string; ends_at: string };
      return { ...res.data, shift: sh };
    };

    switch (action) {
      case 'signup': {
        if (!isUuid(body.shiftId)) return badRequest('MISSING_ID');
        const sh = await supabase.from('event_shifts').select('id, self_signup, ends_at').eq('id', body.shiftId).maybeSingle();
        if (sh.error) throw sh.error;
        if (!sh.data) throw new Error('SHIFT_NOT_FOUND');
        if (!sh.data.self_signup) return badRequest('SHIFT_NO_SELF_SIGNUP');
        if (new Date(sh.data.ends_at).getTime() < Date.now()) return badRequest('SHIFT_ENDED');
        const rpc = await supabase.rpc('event_shift_signup', { p_shift_id: body.shiftId, p_user_id: user.id, p_assigned_by: 'self', p_ignore_capacity: false });
        if (rpc.error) throw rpc.error;
        return NextResponse.json({ ok: true, id: rpc.data });
      }
      case 'cancel': {
        const a = await loadOwnAssignment(body.assignmentId);
        if (new Date(a.shift.starts_at).getTime() - Date.now() <= SELF_CANCEL_HOURS * 3600_000) return badRequest('SHIFT_CANCEL_TOO_LATE');
        const up = await supabase.from('event_shift_assignments').update({ status: 'cancelled', updated_at: now }).eq('id', a.id);
        if (up.error) throw up.error;
        await supabase.from('event_shift_swaps').update({ status: 'withdrawn', resolved_at: now }).eq('assignment_id', a.id).eq('status', 'open');
        await syncShiftStaffAfterChange(supabase, { eventId: a.shift.event_id, fromUserId: user.id });
        return NextResponse.json({ ok: true });
      }
      case 'offer': {
        const a = await loadOwnAssignment(body.assignmentId);
        if (new Date(a.shift.ends_at).getTime() < Date.now()) return badRequest('SHIFT_ENDED');
        const toUserId = isUuid(body.toUserId) && body.toUserId !== user.id ? body.toUserId : null;
        const ins = await supabase
          .from('event_shift_swaps')
          .insert([{ assignment_id: a.id, shift_id: a.shift_id, from_user_id: user.id, to_user_id: toUserId, note: body.note ? String(body.note).trim().slice(0, 500) : null }])
          .select('id')
          .single();
        if (ins.error) {
          if ((ins.error as { code?: string }).code === '23505') return NextResponse.json({ error: 'SWAP_ALREADY_OPEN' }, { status: 409 });
          throw ins.error;
        }
        return NextResponse.json({ ok: true, id: ins.data.id });
      }
      case 'withdraw': {
        if (!isUuid(body.swapId)) return badRequest('MISSING_ID');
        const up = await supabase
          .from('event_shift_swaps')
          .update({ status: 'withdrawn', resolved_at: now })
          .eq('id', body.swapId)
          .eq('from_user_id', user.id)
          .eq('status', 'open')
          .select('id');
        if (up.error) throw up.error;
        if (!up.data?.length) throw new Error('SWAP_NOT_OPEN');
        return NextResponse.json({ ok: true });
      }
      case 'accept': {
        if (!isUuid(body.swapId)) return badRequest('MISSING_ID');
        const rpc = await supabase.rpc('event_shift_swap_accept', { p_swap_id: body.swapId, p_user_id: user.id });
        if (rpc.error) throw rpc.error;
        const sw = await supabase.from('event_shift_swaps').select('from_user_id, event_shifts!inner(event_id)').eq('id', body.swapId).maybeSingle();
        const sh = sw.data ? ((Array.isArray(sw.data.event_shifts) ? sw.data.event_shifts[0] : sw.data.event_shifts) as { event_id: string }) : null;
        if (sw.data && sh?.event_id) await syncShiftStaffAfterChange(supabase, { eventId: sh.event_id, fromUserId: sw.data.from_user_id, toUserId: user.id });
        return NextResponse.json({ ok: true, id: rpc.data });
      }
      default:
        return badRequest('UNKNOWN_ACTION');
    }
  } catch (e) {
    return routeError(e);
  }
}
