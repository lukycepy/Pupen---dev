import { getServerSupabase } from '@/lib/supabase-server';

/** Účast po akcích za poslední rok, jen počty (INT-035). */
export async function attendanceRows() {
  const db = getServerSupabase();
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const events = await db.from('events').select('id, title_cs, starts_at').gte('starts_at', since).lte('starts_at', new Date().toISOString()).is('deleted_at', null).order('starts_at').limit(500);
  if (events.error) throw events.error;
  const ids = events.data.map((e) => e.id as string);
  const regs = ids.length ? await db.from('event_registrations').select('event_id, checked_in_at').eq('status', 'confirmed').in('event_id', ids).limit(30000) : { data: [], error: null };
  if (regs.error) throw regs.error;
  return events.data.map((e) => {
    const own = (regs.data ?? []).filter((r) => r.event_id === e.id);
    return { date: (e.starts_at as string).slice(0, 10), event: e.title_cs as string, registrations: own.length, attended: own.filter((r) => r.checked_in_at).length };
  });
}
