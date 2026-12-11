import { getServerSupabase } from '@/lib/supabase-server';

export const SKILL_PRESETS = ['Grafika', 'Foto/Video', 'IT', 'Řidičák B', 'Zdravotník', 'Copywriting'] as const;

export async function getPointsBalance(userId: string, supabase = getServerSupabase()) {
  const res = await supabase.from('point_ledger').select('delta').eq('user_id', userId).limit(20000);
  if (res.error) throw res.error;
  return ((res.data || []) as Array<{ delta: number }>).reduce((s, r) => s + Number(r.delta || 0), 0);
}

/** Připíše (kladné) nebo odečte (záporné) body. Nulová změna se ignoruje. */
export async function addPoints(
  input: { userId: string; delta: number; reason: string; refType?: string | null; refId?: string | null; byEmail?: string | null },
  supabase = getServerSupabase(),
) {
  const delta = Math.trunc(input.delta);
  if (!delta) return;
  const res = await supabase.from('point_ledger').insert([
    { user_id: input.userId, delta, reason: input.reason.slice(0, 300), ref_type: input.refType || null, ref_id: input.refId || null, created_by_email: input.byEmail || null },
  ]);
  if (res.error) throw res.error;
}

/** Očistí seznam dovedností: trim, max 30 znaků, max 20 položek, bez duplicit. */
export function normalizeSkills(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of input) {
    const s = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);
    const k = s.toLowerCase();
    if (!s || seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= 20) break;
  }
  return out;
}
