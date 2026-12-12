import { createHash } from 'node:crypto';
import { getServerSupabase } from '@/lib/supabase-server';

export const QUESTION_STATUSES = ['pending', 'approved', 'answered', 'hidden'] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];
export type EventQuestion = {
  id: string;
  event_id: string;
  question_text: string;
  author_name: string | null;
  upvotes: number;
  status: QuestionStatus;
  is_pinned: boolean;
  answered_at: string | null;
  created_at: string;
};

const PUBLIC_COLS = 'id, event_id, question_text, author_name, upvotes, status, is_pinned, answered_at, created_at';
const VOTER_RE = /^[A-Za-z0-9_-]{16,64}$/;

export const isVoterId = (v: unknown): v is string => typeof v === 'string' && VOTER_RE.test(v);

/** Hash identifikátoru prohlížeče – na sdílené Wi-Fi na akci nemůže rozhodovat jen IP. */
export const voterHash = (voterId: string, eventId: string) => createHash('sha256').update(`pupen-q:${eventId}:${voterId}`).digest('hex');
export const ipHash = (ip: string) => createHash('sha256').update(`pupen-ip:${ip}`).digest('hex').slice(0, 32);

export function cleanQuestion(raw: unknown) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return s.length >= 3 ? s.slice(0, 500) : null;
}

export async function isQuestionsEnabled(eventId: string) {
  const r = await getServerSupabase().from('events').select('questions_enabled').eq('id', eventId).maybeSingle();
  return !r.error && !!(r.data as { questions_enabled?: boolean } | null)?.questions_enabled;
}

/** Veřejný seznam: připnutý nahoře, pak podle hlasů; zodpovězené na konci. */
export function sortQuestions<T extends Pick<EventQuestion, 'is_pinned' | 'status' | 'upvotes' | 'created_at'>>(rows: T[]) {
  const rank = (q: T) => (q.is_pinned ? 0 : q.status === 'answered' ? 2 : 1);
  return [...rows].sort((a, b) => rank(a) - rank(b) || b.upvotes - a.upvotes || a.created_at.localeCompare(b.created_at));
}

export async function listPublicQuestions(eventId: string) {
  const r = await getServerSupabase()
    .from('event_questions')
    .select(PUBLIC_COLS)
    .eq('event_id', eventId)
    .in('status', ['approved', 'answered'])
    .order('upvotes', { ascending: false })
    .limit(300);
  if (r.error) throw r.error;
  return sortQuestions((r.data || []) as EventQuestion[]);
}

/** Na plátno: připnutý dotaz, jinak nejhlasovanější schválený (nezodpovězený). */
export function pickProjectorQuestion(rows: EventQuestion[]) {
  return rows.find((q) => q.is_pinned) || rows.find((q) => q.status === 'approved') || null;
}

export async function listVotedIds(eventId: string, voterId: string, questionIds: string[]) {
  if (!questionIds.length) return [];
  const r = await getServerSupabase().from('event_question_votes').select('question_id').eq('voter_hash', voterHash(voterId, eventId)).in('question_id', questionIds);
  return r.error ? [] : ((r.data || []) as Array<{ question_id: string }>).map((x) => x.question_id);
}

/** Přepne hlas (podruhé hlas odebere). Vrací nový stav. */
export async function toggleVote(eventId: string, questionId: string, voterId: string) {
  const sb = getServerSupabase();
  const q = await sb.from('event_questions').select('id, status').eq('id', questionId).eq('event_id', eventId).maybeSingle();
  if (q.error) throw q.error;
  if (!q.data || (q.data as { status: string }).status !== 'approved') throw new Error('NOT_FOUND');
  const hash = voterHash(voterId, eventId);
  const ins = await sb.from('event_question_votes').insert({ question_id: questionId, voter_hash: hash });
  if (!ins.error) return true;
  if ((ins.error as { code?: string }).code !== '23505') throw ins.error;
  const del = await sb.from('event_question_votes').delete().eq('question_id', questionId).eq('voter_hash', hash);
  if (del.error) throw del.error;
  return false;
}

/** Změna z moderace; připnutí jednoho dotazu odepne ostatní u akce. */
export async function moderateQuestion(id: string, patch: { status?: QuestionStatus; is_pinned?: boolean }, adminEmail: string | null) {
  const sb = getServerSupabase();
  const cur = await sb.from('event_questions').select('id, event_id, status').eq('id', id).maybeSingle();
  if (cur.error) throw cur.error;
  if (!cur.data) throw new Error('NOT_FOUND');
  const row: Record<string, unknown> = { moderated_by_email: adminEmail };
  if (patch.status) {
    row.status = patch.status;
    row.answered_at = patch.status === 'answered' ? new Date().toISOString() : null;
    if (patch.status !== 'approved') row.is_pinned = false;
  }
  if (patch.is_pinned === true) {
    const un = await sb.from('event_questions').update({ is_pinned: false }).eq('event_id', (cur.data as { event_id: string }).event_id).eq('is_pinned', true);
    if (un.error) throw un.error;
    row.is_pinned = true;
    row.status = 'approved';
    row.answered_at = null;
  } else if (patch.is_pinned === false) row.is_pinned = false;
  const r = await sb.from('event_questions').update(row).eq('id', id);
  if (r.error) throw r.error;
}
