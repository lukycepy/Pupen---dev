import { getServerSupabase } from '@/lib/supabase-server';

export const SPONSOR_TIERS = ['general', 'main', 'partner', 'raffle_donor'] as const;

/** Veřejně viditelná akce (publikovaná) – vrací id + wall_enabled, jinak null. */
export async function getPublishedEvent(id: string) {
  const r = await getServerSupabase()
    .from('events')
    .select('id, title, title_en, date, wall_enabled')
    .eq('id', id)
    .lte('published_at', new Date().toISOString())
    .maybeSingle();
  return r.error ? null : r.data;
}

/** Které sekce mají data (pro zobrazení odkazů). */
export async function getEventSections(id: string, wallEnabled: boolean) {
  const sb = getServerSupabase();
  const cnt = async (t: string) => {
    const r = await sb.from(t).select('id', { count: 'exact', head: true }).eq('event_id', id);
    return r.count || 0;
  };
  const [schedule, prizes, sponsors, cloak, extra] = await Promise.all([
    cnt('event_schedule_items'),
    cnt('event_raffle_prizes'),
    cnt('event_sponsors'),
    // Samostatný dotaz: chybějící sloupec (neaplikovaná migrace) nesmí rozbít detail akce.
    sb.from('events').select('cloakroom_enabled').eq('id', id).maybeSingle(),
    sb.from('events').select('questions_enabled, seating_enabled').eq('id', id).maybeSingle(),
  ]);
  const ex = (extra.error ? null : extra.data) as { questions_enabled?: boolean; seating_enabled?: boolean } | null;
  const cloakroom = !cloak.error && !!(cloak.data as { cloakroom_enabled?: boolean } | null)?.cloakroom_enabled;
  return { schedule: schedule > 0, raffle: prizes > 0, sponsors: sponsors > 0, wall: wallEnabled, cloakroom, questions: !!ex?.questions_enabled, seating: !!ex?.seating_enabled };
}
