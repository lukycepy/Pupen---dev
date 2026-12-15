import { getServerSupabase } from '@/lib/supabase-server';
import { POLL_COLUMNS, POLL_OPTION_COLUMNS, type Poll, type PollOption } from '@/lib/polls';

type OptionInput = { id?: string; label_cs: string; label_en: string; image_url: string | null; starts_at: string | null; ends_at: string | null };

export async function loadPollAdmin(id: string): Promise<(Poll & { options: PollOption[] }) | null> {
  const supabase = getServerSupabase();
  const { data, error } = await supabase.from('polls').select(POLL_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: options, error: oError } = await supabase.from('poll_options').select(POLL_OPTION_COLUMNS).eq('poll_id', id).order('position');
  if (oError) throw oError;
  return { ...(data as Poll), options: (options ?? []) as PollOption[] };
}

export async function pollHasVotes(id: string): Promise<boolean> {
  const { count, error } = await getServerSupabase().from('poll_voters').select('poll_id', { count: 'exact', head: true }).eq('poll_id', id);
  if (error) throw error;
  return (count ?? 0) > 0;
}

/**
 * Uloží možnosti. Bez hlasů je nahradí celé; po prvním hlasu jdou měnit jen texty a obrázky existujících
 * možností (přidání / odebrání by zkreslilo výsledky) — jinak vrací 'locked'.
 */
export async function saveOptions(pollId: string, options: OptionInput[], locked: boolean): Promise<'ok' | 'locked'> {
  const supabase = getServerSupabase();
  if (locked) {
    const { data: current, error } = await supabase.from('poll_options').select('id').eq('poll_id', pollId);
    if (error) throw error;
    const ids = new Set((current ?? []).map((o) => o.id as string));
    if (options.length !== ids.size || options.some((o) => !o.id || !ids.has(o.id))) return 'locked';
    for (const [position, o] of options.entries()) {
      const { error: uError } = await supabase
        .from('poll_options')
        .update({ label_cs: o.label_cs, label_en: o.label_en, image_url: o.image_url, starts_at: o.starts_at, ends_at: o.ends_at, position })
        .eq('id', o.id as string)
        .eq('poll_id', pollId);
      if (uError) throw uError;
    }
    return 'ok';
  }
  const { error: dError } = await supabase.from('poll_options').delete().eq('poll_id', pollId);
  if (dError) throw dError;
  const { error: iError } = await supabase
    .from('poll_options')
    .insert(options.map((o, position) => ({ poll_id: pollId, label_cs: o.label_cs, label_en: o.label_en, image_url: o.image_url, starts_at: o.starts_at, ends_at: o.ends_at, position })));
  if (iError) throw iError;
  return 'ok';
}

export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string })?.code === '23505';
}
