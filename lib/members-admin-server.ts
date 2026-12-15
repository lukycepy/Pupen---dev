import { getServerSupabase } from '@/lib/supabase-server';

/**
 * MEM-038: změna funkce člena se zapisuje do historie. Otevřený záznam předchozí funkce se uzavře dnešním dnem
 * a pro novou funkci vznikne nový. Volat jen po guardu (service role).
 */
export async function recordPositionChange(profileId: string, before: string | null, after: string | null, actorId: string): Promise<void> {
  const normalized = (v: string | null) => (v && v.trim() ? v.trim() : null);
  const oldPos = normalized(before);
  const newPos = normalized(after);
  if (oldPos === newPos) return;
  const supabase = getServerSupabase();
  const today = new Date().toISOString().slice(0, 10);
  if (oldPos) {
    const { error } = await supabase.from('member_position_history').update({ end_date: today }).eq('profile_id', profileId).is('end_date', null);
    if (error) throw error;
  }
  if (newPos) {
    const { error } = await supabase.from('member_position_history').insert({ profile_id: profileId, position: newPos, start_date: today, created_by: actorId });
    if (error) throw error;
  }
}

/** Hodnota CSV buňky s ochranou proti formula injection. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : typeof value === 'boolean' ? (value ? 'ano' : 'ne') : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
