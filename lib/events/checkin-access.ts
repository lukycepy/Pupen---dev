import { getBearerToken, getEffectiveProfileByToken, requireUser } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';

export type CheckInScope = 'admin' | 'staff';

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * Smí uživatel odbavovat vstupenky akce `eventId`?
 *  - admin (has_admin_access) – stejně jako dřív (requireAdmin v check-in API),
 *  - jinak jen člen týmu akce (event_staff.can_check_in) nebo přiřazený na směnu s grants_check_in
 *    (SQL funkce event_checkin_allowed, migrace 104). Plná admin práva k tomu nepotřebuje.
 * Vyhazuje 'Unauthorized' / 'Forbidden' jako ostatní guardy.
 */
export async function requireEventCheckIn(req: Request, eventId: string) {
  const token = getBearerToken(req);
  if (!token) throw new Error('Unauthorized');
  const user = await requireUser(req);
  const { profile } = await getEffectiveProfileByToken(token);
  if (profile?.has_admin_access) return { user, scope: 'admin' as CheckInScope };
  if (!UUID_RE.test(eventId)) throw new Error('Forbidden');
  const allowed = await canUserCheckIn(eventId, user.id);
  if (!allowed) throw new Error('Forbidden');
  return { user, scope: 'staff' as CheckInScope };
}

export async function canUserCheckIn(eventId: string, userId: string) {
  const supabase = getServerSupabase();
  const res = await supabase.rpc('event_checkin_allowed', { p_event_id: eventId, p_user_id: userId });
  if (res.error) throw res.error;
  return res.data === true;
}

/** Akce, které smí uživatel odbavovat bez admin práv (pro výběr ve čtečce v /clen). */
export async function listCheckInEvents(userId: string) {
  const supabase = getServerSupabase();
  const [staff, assignments] = await Promise.all([
    supabase.from('event_staff').select('event_id').eq('user_id', userId).eq('can_check_in', true),
    supabase
      .from('event_shift_assignments')
      .select('status, event_shifts!inner(event_id, grants_check_in)')
      .eq('user_id', userId)
      .in('status', ['assigned', 'completed'])
      .eq('event_shifts.grants_check_in', true),
  ]);
  if (staff.error) throw staff.error;
  if (assignments.error) throw assignments.error;
  const ids = new Set<string>();
  for (const r of staff.data || []) ids.add(String(r.event_id));
  for (const r of (assignments.data || []) as Array<{ event_shifts: { event_id: string } | Array<{ event_id: string }> }>) {
    const sh = Array.isArray(r.event_shifts) ? r.event_shifts[0] : r.event_shifts;
    if (sh?.event_id) ids.add(String(sh.event_id));
  }
  if (!ids.size) return [];
  const since = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
  const ev = await supabase
    .from('events')
    .select('id, title, title_en, date')
    .in('id', Array.from(ids))
    .gte('date', since)
    .order('date', { ascending: true });
  if (ev.error) throw ev.error;
  return (ev.data || []) as Array<{ id: string; title: string; title_en: string | null; date: string | null }>;
}
