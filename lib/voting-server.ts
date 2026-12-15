import { countEligibleVoters } from '@/lib/members-server';
import { getServerSupabase } from '@/lib/supabase-server';
import {
  QUESTION_COLUMNS,
  SESSION_COLUMNS,
  computeResult,
  normalizeQuestion,
  normalizeTally,
  type MemberQuestionView,
  type MemberVotingPayload,
  type NamedVote,
  type ProjectionPayload,
  type Tally,
  type VotingQuestion,
  type VotingSession,
} from '@/lib/voting';

/**
 * Modul 4: serverové pomocníky hlasování (service role). Volat až po guardu: requireUser + viditelnost modulu,
 * requireModulePermission('voting'), nebo po ověření tajného tokenu projekce.
 *
 * Kdy jsou výsledky vidět rozhoduje tento soubor: členům a projekci jen u uzavřeného bodu (během hlasování jen
 * počet hlasujících), jmenovité hlasy jen u uzavřeného veřejného hlasování (VOT-003). U tajného hlasování
 * jmenovité hlasy neexistují vůbec (voter_user_id je v DB null).
 */

export async function loadSession(id: string): Promise<VotingSession | null> {
  const { data, error } = await getServerSupabase().from('voting_sessions').select(SESSION_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as VotingSession | null) ?? null;
}

export async function loadActiveSession(): Promise<VotingSession | null> {
  const { data, error } = await getServerSupabase().from('voting_sessions').select(SESSION_COLUMNS).eq('status', 'active').limit(1).maybeSingle();
  if (error) throw error;
  return (data as VotingSession | null) ?? null;
}

export async function loadQuestions(sessionId: string): Promise<VotingQuestion[]> {
  const { data, error } = await getServerSupabase()
    .from('voting_questions')
    .select(QUESTION_COLUMNS)
    .eq('session_id', sessionId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => normalizeQuestion(row as Record<string, unknown>));
}

export async function tallyQuestion(questionId: string): Promise<Tally> {
  const { data, error } = await getServerSupabase().rpc('voting_question_tally', { p_question_id: questionId });
  if (error) throw error;
  return normalizeTally(data);
}

export async function countParticipants(questionIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>(questionIds.map((id) => [id, 0]));
  if (!questionIds.length) return out;
  const { data, error } = await getServerSupabase().from('voting_participation').select('question_id').in('question_id', questionIds).limit(100000);
  if (error) throw error;
  for (const row of data ?? []) out.set(row.question_id as string, (out.get(row.question_id as string) ?? 0) + 1);
  return out;
}

/** Jmenovité hlasy veřejného hlasování. Pro tajný bod vrací null (a v DB stejně nejsou). */
export async function loadNamedVotes(question: Pick<VotingQuestion, 'id' | 'is_secret'>): Promise<NamedVote[] | null> {
  if (question.is_secret) return null;
  const supabase = getServerSupabase();
  const { data, error } = await supabase.from('voting_ballots').select('selected_options, voter_user_id').eq('question_id', question.id).not('voter_user_id', 'is', null).limit(10000);
  if (error) throw error;
  const ids = [...new Set((data ?? []).map((b) => b.voter_user_id as string))];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data: profiles, error: pError } = await supabase.from('profiles').select('id, full_name, username').in('id', ids);
    if (pError) throw pError;
    for (const p of profiles ?? []) names.set(p.id as string, (p.full_name as string) || (p.username as string) || '—');
  }
  return (data ?? [])
    .map((b) => ({ name: names.get(b.voter_user_id as string) ?? '—', selected: Array.isArray(b.selected_options) ? (b.selected_options as string[]) : [] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'cs'));
}

/** Hlasovací kabina člena: aktivní schůze, její body, můj stav hlasování a výsledky uzavřených bodů. */
export async function buildMemberPayload(userId: string, eligible: boolean): Promise<MemberVotingPayload> {
  const [session, eligibleCount] = await Promise.all([loadActiveSession(), countEligibleVoters()]);
  if (!session) return { eligible, eligibleCount, session: null, questions: [] };
  const questions = await loadQuestions(session.id);
  const ids = questions.map((q) => q.id);
  const [participants, mine] = await Promise.all([
    countParticipants(ids),
    ids.length
      ? getServerSupabase().from('voting_participation').select('question_id').eq('user_id', userId).in('question_id', ids)
      : Promise.resolve({ data: [] as { question_id: string }[], error: null }),
  ]);
  if (mine.error) throw mine.error;
  const voted = new Set((mine.data ?? []).map((r) => r.question_id as string));

  const views: MemberQuestionView[] = await Promise.all(
    questions.map(async (q) => {
      const closed = q.status === 'closed';
      const result = closed ? computeResult(q, await tallyQuestion(q.id), session.quorum_required) : null;
      const { session_id: _sessionId, ...rest } = q;
      void _sessionId;
      return {
        ...rest,
        has_voted: voted.has(q.id),
        participants: participants.get(q.id) ?? 0,
        result,
        named_votes: closed ? await loadNamedVotes(q) : null,
      };
    }),
  );
  return { eligible, eligibleCount, session, questions: views };
}

/** Data 16:9 projekce: otevřený bod (jen počet hlasujících), jinak poslední uzavřený bod s výsledkem. */
export async function buildProjectionPayload(session: VotingSession): Promise<ProjectionPayload> {
  const [questions, eligibleCount] = await Promise.all([loadQuestions(session.id), countEligibleVoters()]);
  const open = questions.find((q) => q.status === 'open');
  const lastClosed = questions
    .filter((q) => q.status === 'closed' && q.closed_at)
    .sort((a, b) => new Date(b.closed_at as string).getTime() - new Date(a.closed_at as string).getTime())[0];
  const current = open ?? lastClosed ?? null;

  let question: ProjectionPayload['question'] = null;
  if (current) {
    const tally = await tallyQuestion(current.id);
    question = {
      id: current.id,
      sort_order: current.sort_order,
      title_cs: current.title_cs,
      title_en: current.title_en,
      description_cs: current.description_cs,
      description_en: current.description_en,
      question_type: current.question_type,
      options: current.options,
      max_choices: current.max_choices,
      is_secret: current.is_secret,
      status: current.status,
      participants: tally.participants,
      // Průběžné výsledky se během hlasování nikdy neposílají (ani u veřejného hlasování).
      result: current.status === 'closed' ? computeResult(current, tally, session.quorum_required) : null,
    };
  }

  return {
    session: { title_cs: session.title_cs, title_en: session.title_en, status: session.status, quorum_required: session.quorum_required, starts_at: session.starts_at },
    eligibleCount,
    question,
    agenda: questions.map((q) => ({ id: q.id, title_cs: q.title_cs, title_en: q.title_en, status: q.status })),
    serverTime: new Date().toISOString(),
  };
}

/** Kód chyby z cast_vote() (raise exception '<kód>') → kód pro UI. */
export function voteErrorCode(message: string | undefined): string {
  const known = ['not_member', 'module_hidden', 'question_not_found', 'question_not_open', 'invalid_selection', 'already_voted', 'unauthorized'];
  const hit = known.find((code) => (message ?? '').includes(code));
  return hit ?? 'server_error';
}
