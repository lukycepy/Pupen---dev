import { DEFAULT_EXTRAS, EXTRAS_COLUMNS, parseExtras, type EventExtras } from '@/lib/event-extras';
import { getReaderSupabase } from '@/lib/public-content';
import { getServerSupabase } from '@/lib/supabase-server';

/** Veřejné čtení přes RLS (viditelnost jako u akce). Chyba nebo chybějící tabulka = výchozí hodnoty. */
export async function readEventExtras(eventIds: string[]): Promise<Map<string, EventExtras>> {
  const out = new Map<string, EventExtras>();
  if (!eventIds.length) return out;
  try {
    const supabase = await getReaderSupabase();
    if (!supabase) return out;
    const { data, error } = await supabase.from('event_extras').select(`event_id, ${EXTRAS_COLUMNS}`).in('event_id', eventIds).abortSignal(AbortSignal.timeout(3000));
    if (error) throw error;
    for (const row of data ?? []) out.set((row as { event_id: string }).event_id, parseExtras(row));
  } catch (error) {
    console.error('[event-extras]', error instanceof Error ? error.message : error);
  }
  return out;
}

/** Service role: volat jen po guardu nebo po ověření tajného tokenu vstupenky. */
export async function loadEventExtrasAdmin(eventId: string): Promise<EventExtras> {
  const { data, error } = await getServerSupabase().from('event_extras').select(EXTRAS_COLUMNS).eq('event_id', eventId).maybeSingle();
  if (error) throw error;
  return data ? parseExtras(data) : DEFAULT_EXTRAS;
}
