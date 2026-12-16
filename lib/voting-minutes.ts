import { countEligibleVoters } from '@/lib/members-server';
import { computeResult, questionQuorum, type NamedVote, type QuestionResult, type VotingQuestion, type VotingSession } from '@/lib/voting';
import { countParticipants, loadNamedVotes, loadQuestions, loadSession, tallyQuestion } from '@/lib/voting-server';

/**
 * Podklady pro zápis z hlasování (VOT-005, ADM-014): CSV export i tisknutelný zápis pro archiv spolku.
 * Volat jen po requireModulePermission(…, 'voting', …) / ověření oprávnění na stránce (service role).
 */
export type MinutesQuestion = VotingQuestion & { participants: number; result: QuestionResult | null; named_votes: NamedVote[] | null };
export type Minutes = { session: VotingSession; eligibleCount: number; questions: MinutesQuestion[]; generatedAt: string };

export async function buildMinutes(sessionId: string): Promise<Minutes | null> {
  const session = await loadSession(sessionId);
  if (!session) return null;
  const [questions, eligibleCount] = await Promise.all([loadQuestions(sessionId), countEligibleVoters()]);
  const participants = await countParticipants(questions.map((q) => q.id));
  const items = await Promise.all(
    questions.map(async (q) => ({
      ...q,
      participants: participants.get(q.id) ?? 0,
      result: q.status === 'closed' ? computeResult(q, await tallyQuestion(q.id), questionQuorum(q, session.quorum_required)) : null,
      named_votes: q.status === 'closed' ? await loadNamedVotes(q) : null,
    })),
  );
  return { session, eligibleCount, questions: items, generatedAt: new Date().toISOString() };
}
