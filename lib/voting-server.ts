import { countEligibleVoters } from '@/lib/members-server';
import { getServerSupabase } from '@/lib/supabase-server';
import {
  QUESTION_COLUMNS,
  SESSION_COLUMNS,
  computeResult,
  questionQuorum,
  concludedAt,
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
import { displayName } from '@/lib/real-name';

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
  const { data, error } = await getServerSupabase().from('voting_sessions').select(SESSION_COLUMNS).in('status', ['active', 'paused']).limit(1).maybeSingle();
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
  const items = (data ?? []).map((row) => normalizeQuestion(row as Record<string, unknown>));
  const names = await loadProfileNames(items.map((q) => q.proposed_by).filter((id): id is string => !!id));
  return items.map((q) => ({ ...q, proposer_name: q.proposed_by ? (names.get(q.proposed_by) ?? null) : null }));
}

/** Jména profilů (pro navrhovatele bodů). Chybějící profil = bez jména. */
export async function loadProfileNames(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids)];
  if (!unique.length) return out;
  const { data, error } = await getServerSupabase().from('profiles').select('id, full_name, username').in('id', unique);
  if (error) throw error;
  for (const p of data ?? []) out.set(p.id as string, displayName(p as Parameters<typeof displayName>[0]));
  return out;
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
    for (const p of profiles ?? []) names.set(p.id as string, displayName(p as Parameters<typeof displayName>[0]));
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
  const groupRows = await getServerSupabase().from('voting_group_members').select('group_key').eq('user_id', userId);
  if (groupRows.error) console.error('[voting] okruhy:', groupRows.error.message);
  const myGroups = new Set((groupRows.data ?? []).map((r) => r.group_key as string));
  // VOT-023: plné moci aktivní schůze (jen když jsou povolené).
  let proxies: { id: string; name: string }[] = [];
  let proxyGranted = false;
  const proxyVoted = new Map<string, string[]>();
  if (session.allow_proxies && eligible) {
    const { data: rows, error } = await getServerSupabase().from('voting_proxies').select('from_user, to_user').eq('session_id', session.id).or(`from_user.eq.${userId},to_user.eq.${userId}`);
    if (error) throw error;
    proxyGranted = (rows ?? []).some((r) => r.from_user === userId);
    const grantors = (rows ?? []).filter((r) => r.to_user === userId).map((r) => r.from_user as string);
    if (grantors.length) {
      const [{ data: people, error: peopleError }, { data: done, error: doneError }] = await Promise.all([
        getServerSupabase().from('profiles').select('id, full_name, username').in('id', grantors),
        getServerSupabase().from('voting_participation').select('question_id, user_id').in('user_id', grantors).in('question_id', ids),
      ]);
      if (peopleError) throw peopleError;
      if (doneError) throw doneError;
      proxies = (people ?? []).map((p) => ({ id: p.id as string, name: displayName(p as Parameters<typeof displayName>[0]) }));
      for (const row of done ?? []) proxyVoted.set(row.question_id as string, [...(proxyVoted.get(row.question_id as string) ?? []), row.user_id as string]);
    }
  }
  const voted = new Set((mine.data ?? []).map((r) => r.question_id as string));
  const docIds = Array.from(new Set(questions.flatMap((q) => q.attachments.map((a) => a.document_id))));
  const docTitles = new Map<string, { id: string; title_cs: string; title_en: string }>();
  if (docIds.length) {
    const { data: docs, error: docsError } = await getServerSupabase().from('member_documents').select('id, title_cs, title_en').in('id', docIds);
    if (docsError) console.error('[voting] přílohy:', docsError.message);
    for (const d of docs ?? []) docTitles.set(d.id as string, { id: d.id as string, title_cs: d.title_cs as string, title_en: d.title_en as string });
  }

  const views: MemberQuestionView[] = await Promise.all(
    questions.map(async (q) => {
      const closed = q.status === 'closed';
      const result = closed ? computeResult(q, await tallyQuestion(q.id), questionQuorum(q, session.quorum_required)) : null;
      const canVote = eligible && (!q.audience_group || myGroups.has(q.audience_group));
      const { session_id: _sessionId, ...rest } = q;
      void _sessionId;
      return {
        ...rest,
        attachment_docs: q.attachments.map((a) => docTitles.get(a.document_id)).filter((d): d is { id: string; title_cs: string; title_en: string } => !!d),
        has_voted: voted.has(q.id),
        can_vote: canVote,
        proxy_voted: proxyVoted.get(q.id) ?? [],
        participants: participants.get(q.id) ?? 0,
        result,
        named_votes: closed ? await loadNamedVotes(q) : null,
      };
    }),
  );
  return { eligible, eligibleCount, session, questions: views, proxies, proxy_granted: proxyGranted };
}

/** Data 16:9 projekce: otevřený bod (jen počet hlasujících), jinak poslední uzavřený bod s výsledkem. */
export async function buildProjectionPayload(session: VotingSession): Promise<ProjectionPayload> {
  const [questions, eligibleCount] = await Promise.all([loadQuestions(session.id), countEligibleVoters()]);
  const open = questions.find((q) => q.status === 'open');
  // Poslední uzavřený nebo zrušený bod (zrušený se ukáže jako „HLASOVÁNÍ ZRUŠENO“).
  const lastClosed = questions
    .filter((q) => q.status === 'closed' || q.status === 'annulled')
    .sort((a, b) => concludedAt(b) - concludedAt(a))[0];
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
      closes_at: current.closes_at,
      participants: tally.participants,
      round_number: current.round_number,
      proposer_name: current.proposer_name ?? null,
      annulled_reason: current.status === 'annulled' ? current.annulled_reason : null,
      // Průběžné výsledky se během hlasování nikdy neposílají (ani u veřejného hlasování).
      result: current.status === 'closed' ? computeResult(current, tally, session.quorum_required) : null,
    };
  }

  return {
    session: { title_cs: session.title_cs, title_en: session.title_en, status: session.status, pause_reason: session.pause_reason, quorum_required: current ? questionQuorum(current, session.quorum_required) : session.quorum_required, starts_at: session.starts_at },
    eligibleCount: current?.eligible_snapshot ?? eligibleCount,
    question,
    agenda: questions.map((q) => ({ id: q.id, title_cs: q.title_cs, title_en: q.title_en, status: q.status })),
    serverTime: new Date().toISOString(),
  };
}

/** Kód chyby z cast_vote() (raise exception '<kód>') → kód pro UI. */
export function voteErrorCode(message: string | undefined): string {
  const known = ['no_proxy', 'proxy_granted', 'not_eligible', 'session_paused', 'receipt_invalid', 'not_member', 'module_hidden', 'question_not_found', 'question_not_open', 'invalid_selection', 'already_voted', 'unauthorized'];
  const hit = known.find((code) => (message ?? '').includes(code));
  return hit ?? 'server_error';
}

/** Kde nový bod zařadit: na konec programu, nebo hned za aktuálně otevřený / poslední uzavřený (zrušený) bod. */
export type InsertPosition = 'end' | 'next';

/** Pořadí (sort_order) pro nový bod. Následující body se posunou o +1, takže pořadí zůstává souvislé a bez kolizí. */
export async function makeRoomForQuestion(sessionId: string, position: InsertPosition, afterOrder?: number): Promise<number> {
  const supabase = getServerSupabase();
  const questions = await loadQuestions(sessionId);
  let order: number;
  if (afterOrder !== undefined) {
    order = afterOrder + 1;
  } else if (position === 'end' || !questions.length) {
    return questions.reduce((max, q) => Math.max(max, q.sort_order), -1) + 1;
  } else {
    const open = questions.find((q) => q.status === 'open');
    const concluded = questions.filter((q) => q.status === 'closed' || q.status === 'annulled');
    const ref = open ? open.sort_order : concluded.length ? Math.max(...concluded.map((q) => q.sort_order)) : -1;
    order = ref + 1;
  }
  const later = questions.filter((q) => q.sort_order >= order).sort((a, b) => b.sort_order - a.sort_order);
  for (const q of later) {
    const { error } = await supabase.from('voting_questions').update({ sort_order: q.sort_order + 1 }).eq('id', q.id);
    if (error) throw error;
  }
  return order;
}

export type ArchiveItem = {
  session: Pick<VotingSession, 'id' | 'title_cs' | 'title_en' | 'closed_at' | 'starts_at'>;
  question: Pick<VotingQuestion, 'id' | 'title_cs' | 'title_en' | 'description_cs' | 'description_en' | 'question_type' | 'options' | 'is_secret' | 'round_number' | 'tiebreak_option'>;
  result: ReturnType<typeof computeResult>;
};

/** Hledaný text bezpečně do PostgREST filtru `or(...)`. */
function sanitizeArchiveSearch(raw: string): string {
  return raw.replace(/[,()*%_\\:"']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

/**
 * Archiv uzavřených hlasování a usnesení (VOT-036) s fulltextovým hledáním v názvu a popisu bodu i schůze.
 * Jen uzavřené (ne zrušené) body uzavřených nebo archivních schůzí; výsledky jen jako součty, jmenovité hlasy ne.
 * Volat až po ověření, že uživatel je člen nebo správce.
 */
export async function loadVotingArchive(rawQuery: string, limit = 50): Promise<ArchiveItem[]> {
  const supabase = getServerSupabase();
  const { data: sessions, error } = await supabase
    .from('voting_sessions')
    .select(SESSION_COLUMNS)
    .in('status', ['closed', 'archived'])
    .order('closed_at', { ascending: false, nullsFirst: false })
    .limit(200);
  if (error) throw error;
  const bySession = new Map((sessions ?? []).map((s) => [s.id as string, s as unknown as VotingSession]));
  if (!bySession.size) return [];
  const q = sanitizeArchiveSearch(rawQuery);
  let query = supabase.from('voting_questions').select(QUESTION_COLUMNS).in('session_id', [...bySession.keys()]).eq('status', 'closed');
  if (q) query = query.or(`title_cs.ilike."*${q}*",title_en.ilike."*${q}*",description_cs.ilike."*${q}*",description_en.ilike."*${q}*"`);
  const { data, error: qError } = await query.order('closed_at', { ascending: false, nullsFirst: false }).limit(limit);
  if (qError) throw qError;
  return Promise.all(
    (data ?? []).map(async (row) => {
      const question = normalizeQuestion(row as Record<string, unknown>);
      const session = bySession.get(question.session_id)!;
      return {
        session: { id: session.id, title_cs: session.title_cs, title_en: session.title_en, closed_at: session.closed_at, starts_at: session.starts_at },
        question: {
          id: question.id,
          title_cs: question.title_cs,
          title_en: question.title_en,
          description_cs: question.description_cs,
          description_en: question.description_en,
          question_type: question.question_type,
          options: question.options,
          is_secret: question.is_secret,
          round_number: question.round_number,
          tiebreak_option: question.tiebreak_option,
        },
        result: computeResult(question, await tallyQuestion(question.id), questionQuorum(question, session.quorum_required)),
      };
    }),
  );
}

/**
 * Účast na schůzi (MEM-029): člen je „přítomen“, pokud hlasoval alespoň u jednoho bodu schůze (zaznamenává se jen
 * to, že hlasoval, nikdy jak). Volat až po guardu (voting/view).
 */
export async function loadSessionAttendance(sessionId: string): Promise<{ id: string; name: string }[]> {
  const supabase = getServerSupabase();
  const { data: questions, error } = await supabase.from('voting_questions').select('id').eq('session_id', sessionId);
  if (error) throw error;
  const ids = (questions ?? []).map((q) => q.id as string);
  if (!ids.length) return [];
  const { data, error: pError } = await supabase.from('voting_participation').select('user_id').in('question_id', ids).not('user_id', 'is', null).limit(100000);
  if (pError) throw pError;
  const userIds = [...new Set((data ?? []).map((r) => r.user_id as string))];
  const names = await loadProfileNames(userIds);
  return userIds.map((id) => ({ id, name: names.get(id) ?? '—' })).sort((a, b) => a.name.localeCompare(b.name, 'cs'));
}

/** Počet schůzí, na kterých člen hlasoval alespoň u jednoho bodu (MEM-029). Chyba = 0 (render nesmí padat). */
export async function countMeetingsAttended(userId: string): Promise<number> {
  try {
    const supabase = getServerSupabase();
    const { data, error } = await supabase.from('voting_participation').select('question_id').eq('user_id', userId).limit(5000);
    if (error) throw error;
    const qIds = [...new Set((data ?? []).map((r) => r.question_id as string))];
    if (!qIds.length) return 0;
    const { data: qs, error: qError } = await supabase.from('voting_questions').select('session_id').in('id', qIds);
    if (qError) throw qError;
    return new Set((qs ?? []).map((q) => q.session_id as string)).size;
  } catch (error) {
    console.error('[voting] účast na schůzích:', error instanceof Error ? error.message : error);
    return 0;
  }
}
