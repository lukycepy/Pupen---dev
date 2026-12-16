import { BLOCK_COLUMNS, type EventBlock } from '@/lib/event-program';
import { getReaderSupabase } from '@/lib/public-content';
import { getServerSupabase } from '@/lib/supabase-server';

/** Veřejný program přes RLS; chyba nebo chybějící tabulka = bez programu. */
export async function readProgram(eventId: string): Promise<EventBlock[]> {
  try {
    const supabase = await getReaderSupabase();
    if (!supabase) return [];
    const { data, error } = await supabase.from('event_blocks').select(BLOCK_COLUMNS).eq('event_id', eventId).order('starts_at').limit(300).abortSignal(AbortSignal.timeout(3000));
    if (error) throw error;
    return (data ?? []) as EventBlock[];
  } catch (error) {
    console.error('[event-program]', error instanceof Error ? error.message : error);
    return [];
  }
}

export type BlockWithCount = EventBlock & { taken: number; mine: boolean };

/** Bloky s obsazeností v místech. Service role: jen po guardu nebo po ověření tokenu vstupenky. */
export async function loadBlocksWithCounts(eventId: string, registrationId?: string): Promise<BlockWithCount[]> {
  const supabase = getServerSupabase();
  const { data: blocks, error } = await supabase.from('event_blocks').select(BLOCK_COLUMNS).eq('event_id', eventId).order('starts_at').limit(300);
  if (error) throw error;
  const list = (blocks ?? []) as EventBlock[];
  if (!list.length) return [];
  const { data: signups, error: sError } = await supabase
    .from('event_block_signups')
    .select('block_id, registration_id, registration:event_registrations!inner(seats, status)')
    .in('block_id', list.map((b) => b.id))
    .limit(20000);
  if (sError) throw sError;
  const rows = (signups ?? []) as unknown as { block_id: string; registration_id: string; registration: { seats: number; status: string } }[];
  return list.map((b) => ({
    ...b,
    taken: rows.filter((r) => r.block_id === b.id && (r.registration.status === 'confirmed' || r.registration.status === 'pending_payment')).reduce((n, r) => n + r.registration.seats, 0),
    mine: rows.some((r) => r.block_id === b.id && r.registration_id === registrationId),
  }));
}
