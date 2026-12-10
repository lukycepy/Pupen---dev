import type { SupabaseClient } from '@supabase/supabase-js';

export const ASSIGNMENT_ACTIVE = ['assigned', 'completed'] as const;
export const ASSIGNMENT_STATUSES = ['assigned', 'transferred', 'cancelled', 'completed', 'no_show'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

/** Kolik hodin před začátkem směny se člen ještě smí sám odhlásit (potom už jen burza směn). */
export const SELF_CANCEL_HOURS = 24;

export type ShiftRow = {
  id: string;
  event_id: string;
  project_id: string | null;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  capacity: number;
  role: 'organizer' | 'volunteer';
  grants_check_in: boolean;
  self_signup: boolean;
};

export function parseShiftInput(body: Record<string, unknown>, mode: 'create' | 'update') {
  const row: Partial<Omit<ShiftRow, 'id'>> = {};
  if (mode === 'create') {
    const ev = String(body.event_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(ev)) return { ok: false as const, error: 'INVALID_EVENT' };
    row.event_id = ev;
  }
  if (mode === 'create' || 'title' in body) {
    const title = String(body.title ?? '').trim();
    if (!title || title.length > 120) return { ok: false as const, error: 'INVALID_TITLE' };
    row.title = title;
  }
  if ('description' in body) row.description = body.description ? String(body.description).trim().slice(0, 2000) : null;
  for (const k of ['starts_at', 'ends_at'] as const) {
    if (mode === 'create' || k in body) {
      const d = new Date(String(body[k] ?? ''));
      if (Number.isNaN(d.getTime())) return { ok: false as const, error: 'INVALID_TIME' };
      row[k] = d.toISOString();
    }
  }
  if (row.starts_at && row.ends_at && new Date(row.ends_at) <= new Date(row.starts_at)) return { ok: false as const, error: 'INVALID_TIME' };
  if (mode === 'create' || 'capacity' in body) {
    const cap = Math.floor(Number(body.capacity ?? 1));
    if (!Number.isFinite(cap) || cap < 1 || cap > 500) return { ok: false as const, error: 'INVALID_CAPACITY' };
    row.capacity = cap;
  }
  if ('role' in body) row.role = body.role === 'organizer' ? 'organizer' : 'volunteer';
  if ('grants_check_in' in body) row.grants_check_in = body.grants_check_in === true;
  if ('self_signup' in body) row.self_signup = body.self_signup !== false;
  if ('project_id' in body) {
    const p = body.project_id ? String(body.project_id) : null;
    if (p && !/^[0-9a-f-]{36}$/i.test(p)) return { ok: false as const, error: 'INVALID_PROJECT' };
    row.project_id = p;
  }
  return { ok: true as const, row };
}

/**
 * Po předání / zrušení směny: řádky event_staff vzniklé importem ze směn (source = 'shift') patří
 * původnímu člověku → přesunout na nového (předání), nebo odebrat (zrušení), pokud už na akci nemá jinou směnu.
 * Ruční a projektové záznamy se nemění.
 */
export async function syncShiftStaffAfterChange(
  supabase: SupabaseClient,
  input: { eventId: string; fromUserId: string; toUserId?: string | null; actorEmail?: string | null },
) {
  const stillOnShift = await supabase
    .from('event_shift_assignments')
    .select('id, event_shifts!inner(event_id)', { count: 'exact', head: true })
    .eq('user_id', input.fromUserId)
    .in('status', [...ASSIGNMENT_ACTIVE])
    .eq('event_shifts.event_id', input.eventId);
  if (stillOnShift.error) throw stillOnShift.error;

  const row = await supabase
    .from('event_staff')
    .select('id, role, can_check_in')
    .eq('event_id', input.eventId)
    .eq('user_id', input.fromUserId)
    .eq('source', 'shift')
    .maybeSingle();
  if (row.error) throw row.error;
  if (!row.data) return;

  if (!stillOnShift.count) {
    const del = await supabase.from('event_staff').delete().eq('id', row.data.id);
    if (del.error) throw del.error;
  }
  if (input.toUserId) {
    const ins = await supabase.from('event_staff').upsert(
      [{ event_id: input.eventId, user_id: input.toUserId, role: row.data.role, can_check_in: row.data.can_check_in, source: 'shift', added_by_email: input.actorEmail || 'swap' }],
      { onConflict: 'event_id,user_id', ignoreDuplicates: true },
    );
    if (ins.error) throw ins.error;
  }
}
