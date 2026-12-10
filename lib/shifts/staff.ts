import type { SupabaseClient } from '@supabase/supabase-js';

export type StaffRole = 'organizer' | 'volunteer';

type StaffInsert = {
  event_id: string;
  user_id: string;
  role: StaffRole;
  can_check_in: boolean;
  source: 'manual' | 'project' | 'shift';
  source_id: string | null;
  added_by_email: string | null;
};

/**
 * Upsert do event_staff. Existující řádek se jen „povýší“ (can_check_in → true, organizer má přednost),
 * ručně odebrané oprávnění se neobnovuje u importu, pokud ho admin výslovně nezapne (`forceCheckIn`).
 */
async function upsertStaff(supabase: SupabaseClient, rows: StaffInsert[], forceCheckIn: boolean) {
  if (!rows.length) return { added: 0, updated: 0 };
  const eventId = rows[0].event_id;
  const existing = await supabase.from('event_staff').select('id, user_id, role, can_check_in').eq('event_id', eventId).in('user_id', rows.map((r) => r.user_id));
  if (existing.error) throw existing.error;
  const byUser = new Map((existing.data || []).map((r) => [String(r.user_id), r]));
  let added = 0;
  let updated = 0;
  const fresh: StaffInsert[] = [];
  for (const row of rows) {
    const ex = byUser.get(row.user_id);
    if (!ex) {
      fresh.push(row);
      continue;
    }
    const nextRole = ex.role === 'organizer' || row.role === 'organizer' ? 'organizer' : 'volunteer';
    const nextCheck = forceCheckIn ? row.can_check_in : ex.can_check_in || row.can_check_in;
    if (nextRole !== ex.role || nextCheck !== ex.can_check_in) {
      const up = await supabase.from('event_staff').update({ role: nextRole, can_check_in: nextCheck }).eq('id', ex.id);
      if (up.error) throw up.error;
      updated += 1;
    }
  }
  if (fresh.length) {
    const ins = await supabase.from('event_staff').insert(fresh);
    if (ins.error) throw ins.error;
    added = fresh.length;
  }
  return { added, updated };
}

export async function addStaffMember(
  supabase: SupabaseClient,
  input: { eventId: string; userId: string; role: StaffRole; canCheckIn: boolean; actorEmail: string | null },
) {
  return upsertStaff(
    supabase,
    [{ event_id: input.eventId, user_id: input.userId, role: input.role, can_check_in: input.canCheckIn, source: 'manual', source_id: null, added_by_email: input.actorEmail }],
    true,
  );
}

/** Schválení členové projektu → tým akce s oprávněním k odbavení (vedoucí/organizátoři jako organizer). */
export async function importStaffFromProject(supabase: SupabaseClient, input: { eventId: string; projectId: string; actorEmail: string | null }) {
  const members = await supabase.from('project_members').select('user_id, role').eq('project_id', input.projectId).eq('status', 'approved');
  if (members.error) throw members.error;
  const rows: StaffInsert[] = (members.data || []).map((m) => ({
    event_id: input.eventId,
    user_id: String(m.user_id),
    role: m.role === 'lead' || m.role === 'organizer' ? 'organizer' : 'volunteer',
    can_check_in: true,
    source: 'project',
    source_id: input.projectId,
    added_by_email: input.actorEmail,
  }));
  return { ...(await upsertStaff(supabase, rows, false)), total: rows.length };
}

/** Lidé přiřazení na směny akce (všechny, nebo jen jednu) → tým akce s oprávněním k odbavení. */
export async function importStaffFromShifts(supabase: SupabaseClient, input: { eventId: string; shiftId?: string | null; actorEmail: string | null }) {
  let q = supabase
    .from('event_shift_assignments')
    .select('user_id, shift_id, event_shifts!inner(event_id, role)')
    .in('status', ['assigned', 'completed'])
    .eq('event_shifts.event_id', input.eventId);
  if (input.shiftId) q = q.eq('shift_id', input.shiftId);
  const res = await q;
  if (res.error) throw res.error;
  const byUser = new Map<string, StaffInsert>();
  for (const a of (res.data || []) as Array<{ user_id: string; shift_id: string; event_shifts: { role: string } | Array<{ role: string }> }>) {
    const sh = Array.isArray(a.event_shifts) ? a.event_shifts[0] : a.event_shifts;
    const role: StaffRole = sh?.role === 'organizer' ? 'organizer' : 'volunteer';
    const prev = byUser.get(a.user_id);
    if (!prev || role === 'organizer') {
      byUser.set(a.user_id, {
        event_id: input.eventId,
        user_id: a.user_id,
        role,
        can_check_in: true,
        source: 'shift',
        source_id: a.shift_id,
        added_by_email: input.actorEmail,
      });
    }
  }
  const rows = Array.from(byUser.values());
  return { ...(await upsertStaff(supabase, rows, false)), total: rows.length };
}
