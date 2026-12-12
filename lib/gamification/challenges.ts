import { getServerSupabase } from '@/lib/supabase-server';
import { addPoints } from './points';

export type SemesterChallenge = {
  id: string;
  title_cs: string;
  title_en: string | null;
  description_cs: string | null;
  description_en: string | null;
  semester: string;
  reward_points: number;
  target_count: number;
  due_date: string | null;
  auto_approve: boolean;
  is_active: boolean;
  sort_order: number;
};
export type ChallengeCompletion = { id: string; challenge_id: string; user_id: string; note: string | null; proof_url: string | null; status: 'pending' | 'approved' | 'rejected'; created_at: string };
export type ChallengeProgress = SemesterChallenge & { approved: number; pending: number; completed: boolean; open: boolean };

const SEMESTER_RE = /^(ZS|LS) \d{4}\/\d{4}$/;

/** Aktuální semestr ve formátu „ZS 2026/2027“ (ZS od září do ledna, jinak LS). */
export function currentSemester(d = new Date()) {
  const m = d.getMonth() + 1;
  const y = d.getFullYear();
  if (m >= 9) return `ZS ${y}/${y + 1}`;
  if (m === 1) return `ZS ${y - 1}/${y}`;
  return `LS ${y - 1}/${y}`;
}

export function normalizeChallengeInput(b: Record<string, unknown>) {
  const title = String(b.title_cs ?? '').trim().slice(0, 160);
  const semester = String(b.semester ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  const points = Math.trunc(Number(b.reward_points));
  const target = Math.trunc(Number(b.target_count));
  const due = String(b.due_date ?? '').trim();
  if (!title || !SEMESTER_RE.test(semester)) return null;
  if (!Number.isInteger(points) || points < 0 || points > 10000 || !Number.isInteger(target) || target < 1 || target > 100) return null;
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  const opt = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n) || null;
  return {
    title_cs: title,
    title_en: opt(b.title_en, 160),
    description_cs: opt(b.description_cs, 1000),
    description_en: opt(b.description_en, 1000),
    semester,
    reward_points: points,
    target_count: target,
    due_date: due || null,
    auto_approve: !!b.auto_approve,
    is_active: b.is_active !== false,
    sort_order: Math.trunc(Number(b.sort_order) || 0),
  };
}

export const isChallengeOpen = (c: Pick<SemesterChallenge, 'is_active' | 'due_date'>, now = new Date()) =>
  c.is_active && (!c.due_date || c.due_date >= now.toISOString().slice(0, 10));

export function buildProgress(challenges: SemesterChallenge[], completions: Pick<ChallengeCompletion, 'challenge_id' | 'status'>[]): ChallengeProgress[] {
  return challenges.map((c) => {
    const mine = completions.filter((x) => x.challenge_id === c.id);
    const approved = mine.filter((x) => x.status === 'approved').length;
    const pending = mine.filter((x) => x.status === 'pending').length;
    return { ...c, approved, pending, completed: approved >= c.target_count, open: isChallengeOpen(c) };
  });
}

export async function loadMemberChallenges(userId: string) {
  const sb = getServerSupabase();
  const [c, done] = await Promise.all([
    sb.from('semester_challenges').select('*').eq('is_active', true).order('sort_order').order('created_at'),
    sb.from('challenge_completions').select('challenge_id, status').eq('user_id', userId),
  ]);
  if (c.error) throw c.error;
  if (done.error) throw done.error;
  return buildProgress((c.data || []) as SemesterChallenge[], (done.data || []) as ChallengeCompletion[]);
}

/** Po dosažení cíle připíše body do point_ledger (unikátní index zaručí jen jednou). */
export async function awardIfCompleted(userId: string, challengeId: string, byEmail: string | null) {
  const sb = getServerSupabase();
  const [c, cnt] = await Promise.all([
    sb.from('semester_challenges').select('title_cs, reward_points, target_count').eq('id', challengeId).maybeSingle(),
    sb.from('challenge_completions').select('id', { count: 'exact', head: true }).eq('challenge_id', challengeId).eq('user_id', userId).eq('status', 'approved'),
  ]);
  if (c.error) throw c.error;
  const ch = c.data as { title_cs: string; reward_points: number; target_count: number } | null;
  if (!ch || (cnt.count || 0) < ch.target_count || ch.reward_points <= 0) return false;
  try {
    await addPoints({ userId, delta: ch.reward_points, reason: `Semestrální výzva: ${ch.title_cs}`, refType: 'challenge', refId: challengeId, byEmail });
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === '23505') return false;
    throw e;
  }
}

/** Člen přihlásí splnění; u výzev s automatickým schválením se rovnou schválí a případně připíšou body. */
export async function logCompletion(userId: string, challengeId: string, note: string | null, proofUrl: string | null) {
  const sb = getServerSupabase();
  const c = await sb.from('semester_challenges').select('*').eq('id', challengeId).maybeSingle();
  if (c.error) throw c.error;
  const ch = c.data as SemesterChallenge | null;
  if (!ch) throw new Error('NOT_FOUND');
  if (!isChallengeOpen(ch)) throw new Error('CHALLENGE_CLOSED');
  const mine = await sb.from('challenge_completions').select('status').eq('challenge_id', challengeId).eq('user_id', userId).in('status', ['pending', 'approved']);
  if (mine.error) throw mine.error;
  if ((mine.data || []).length >= ch.target_count) throw new Error('CHALLENGE_LIMIT');
  const status = ch.auto_approve ? 'approved' : 'pending';
  const ins = await sb.from('challenge_completions').insert({ challenge_id: challengeId, user_id: userId, note, proof_url: proofUrl, status, decided_at: ch.auto_approve ? new Date().toISOString() : null });
  if (ins.error) throw ins.error;
  const awarded = ch.auto_approve ? await awardIfCompleted(userId, challengeId, null) : false;
  return { status, awarded };
}

export async function decideCompletion(id: string, status: 'approved' | 'rejected', adminEmail: string | null) {
  const sb = getServerSupabase();
  const r = await sb.from('challenge_completions').update({ status, decided_by_email: adminEmail, decided_at: new Date().toISOString() }).eq('id', id).eq('status', 'pending').select('user_id, challenge_id').maybeSingle();
  if (r.error) throw r.error;
  const row = r.data as { user_id: string; challenge_id: string } | null;
  if (!row) throw new Error('NOT_FOUND');
  return status === 'approved' ? awardIfCompleted(row.user_id, row.challenge_id, adminEmail) : false;
}
