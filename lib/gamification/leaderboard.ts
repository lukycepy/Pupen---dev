import { getServerSupabase } from '@/lib/supabase-server';

export type LeaderboardPeriod = 'semester' | 'year' | 'all';
export type LeaderboardEntry = { rank: number; userId: string; name: string; points: number; isMe: boolean };
export type Leaderboard = { period: LeaderboardPeriod; since: string | null; entries: LeaderboardEntry[]; me: LeaderboardEntry | null; participants: number };

/** Začátek aktuálního semestru (zimní od 1. 9., letní od 1. 2.) nebo akademického roku (od 1. 9.). */
export function leaderboardSince(period: LeaderboardPeriod, now = new Date()): string | null {
  if (period === 'all') return null;
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth(); // 0 = leden
  const academicStart = m >= 8 ? Date.UTC(y, 8, 1) : Date.UTC(y - 1, 8, 1);
  if (period === 'year') return new Date(academicStart).toISOString();
  const semesterStart = m >= 8 ? Date.UTC(y, 8, 1) : m >= 1 ? Date.UTC(y, 1, 1) : Date.UTC(y - 1, 8, 1);
  return new Date(semesterStart).toISOString();
}

/** Veřejně jen křestní jméno + iniciála příjmení (soukromí členů). */
export function displayName(first: string | null | undefined, last: string | null | undefined) {
  const f = String(first || '').trim();
  const l = String(last || '').trim();
  if (!f && !l) return 'Člen Pupenu';
  return l ? `${f} ${l.charAt(0).toUpperCase()}.`.trim() : f;
}

/**
 * Žebříček podle získaných bodů (jen kladné pohyby v point_ledger – utracení bodů za odměny pořadí nesnižuje).
 * Shodný počet bodů = shodné pořadí.
 */
export async function getLeaderboard(meId: string | null, period: LeaderboardPeriod = 'semester', limit = 20): Promise<Leaderboard> {
  const sb = getServerSupabase();
  const since = leaderboardSince(period);
  const totals = new Map<string, number>();
  const PAGE = 5000;
  for (let from = 0; from < 200_000; from += PAGE) {
    let q = sb.from('point_ledger').select('user_id, delta').gt('delta', 0).order('id').range(from, from + PAGE - 1);
    if (since) q = q.gte('created_at', since);
    const r = await q;
    if (r.error) throw r.error;
    const rows = (r.data || []) as { user_id: string; delta: number }[];
    for (const row of rows) totals.set(row.user_id, (totals.get(row.user_id) || 0) + Number(row.delta || 0));
    if (rows.length < PAGE) break;
  }

  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const ranked: { userId: string; points: number; rank: number }[] = [];
  sorted.forEach(([userId, points], i) => {
    const prev = ranked[i - 1];
    ranked.push({ userId, points, rank: prev && prev.points === points ? prev.rank : i + 1 });
  });

  const top = ranked.slice(0, Math.max(1, Math.min(limit, 100)));
  const meRow = meId ? ranked.find((r) => r.userId === meId) || null : null;
  const ids = [...new Set([...top.map((r) => r.userId), ...(meRow ? [meRow.userId] : [])])];
  const names = new Map<string, string>();
  if (ids.length) {
    const p = await sb.from('profiles').select('id, first_name, last_name').in('id', ids);
    if (p.error) throw p.error;
    for (const row of (p.data || []) as { id: string; first_name: string | null; last_name: string | null }[]) names.set(row.id, displayName(row.first_name, row.last_name));
  }
  const toEntry = (r: { userId: string; points: number; rank: number }): LeaderboardEntry => ({
    rank: r.rank,
    userId: r.userId,
    name: names.get(r.userId) || displayName(null, null),
    points: r.points,
    isMe: r.userId === meId,
  });
  return { period, since, entries: top.map(toEntry), me: meRow ? toEntry(meRow) : null, participants: ranked.length };
}
