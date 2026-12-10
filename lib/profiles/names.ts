import type { SupabaseClient } from '@supabase/supabase-js';

export type PersonRef = { id: string; name: string; email: string | null };

/** Jména k ID profilů (jedním dotazem). E-mail jen pro admin výstupy – volající rozhoduje, zda ho pošle dál. */
export async function loadPeople(supabase: SupabaseClient, ids: Iterable<string>) {
  const unique = Array.from(new Set(Array.from(ids).filter(Boolean)));
  const map = new Map<string, PersonRef>();
  for (let i = 0; i < unique.length; i += 300) {
    const chunk = unique.slice(i, i + 300);
    const res = await supabase.from('profiles').select('id, email, first_name, last_name').in('id', chunk);
    if (res.error) throw res.error;
    for (const p of (res.data || []) as Array<{ id: string; email: string | null; first_name: string | null; last_name: string | null }>) {
      const name = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
      map.set(p.id, { id: p.id, name: name || (p.email ? p.email.split('@')[0] : '—'), email: p.email });
    }
  }
  return map;
}

/** Pro členské výstupy: jen jméno, bez e-mailu. */
export function publicPerson(map: Map<string, PersonRef>, id: string | null | undefined) {
  if (!id) return null;
  const p = map.get(id);
  return { id, name: p?.name || '—' };
}
