/**
 * Modul 4: sdílené konstanty, typy a čisté funkce spolkového hlasování (VOT-001/002/003/004/012/040).
 * Bez přístupu k DB, používá je server (API, stránky) i klient (hlasovací kabina, projekce, admin).
 */
import type { Lang } from '@/lib/content';

export const VOTING_SESSION_STATUSES = ['draft', 'active', 'paused', 'closed', 'archived'] as const;
export type VotingSessionStatus = (typeof VOTING_SESSION_STATUSES)[number];
export const QUESTION_TYPES = ['yes_no_abstain', 'single_choice', 'multiple_choice', 'ranked'] as const;
/** Členské návrhy bodů pořadové hlasování nenabízejí. */
export const PROPOSAL_QUESTION_TYPES = ['yes_no_abstain', 'single_choice', 'multiple_choice'] as const;
/** VOT-006: okruhy hlasujících (null u bodu = všichni členové). */
export const VOTING_GROUPS = ['committee', 'leadership', 'pr', 'production', 'it', 'finance', 'education'] as const;
export type VotingGroup = (typeof VOTING_GROUPS)[number];
export const COMMENT_MAX = 1000;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const QUESTION_STATUSES = ['pending', 'open', 'closed', 'annulled'] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

/** Pevné volby. „Zdržel se“ je samostatná volba u všech typů otázek (VOT-040). */
export const YES = 'yes';
export const NO = 'no';
export const ABSTAIN = 'abstain';
export const RESERVED_OPTION_IDS = [YES, NO, ABSTAIN] as const;

export const VERDICTS = ['approved', 'rejected', 'inquorate', 'decided', 'tie', 'no_votes'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const VOTING_LIMITS = { title: 300, sessionTitle: 200, description: 5000, options: 20, optionLabel: 200, pauseReason: 200, annulReason: 500, quorumMax: 100000 } as const;
/** Nejvýš tolik nevyřízených členských návrhů na člena a schůzi. */
export const PROPOSAL_MAX_PENDING = 5;
export const OPTION_ID_RE = /^[a-z0-9]{4,16}$/;
/** VOT-027: potvrzení o započtení hlasu (64 hex znaků). */
export const RECEIPT_RE = /^[0-9a-f]{64}$/;
/** VOT-008: kolik hodin před koncem okna jde upozornění nehlasujícím. */
export const VOTING_REMINDER_HOURS = 24;
export const PROJECTION_TOKEN_RE = /^[A-Za-z0-9_-]{32,80}$/;
/** Interval automatické aktualizace hlasování a projekce (CUST-005: polling místo placených služeb). */
export const VOTING_POLL_MS = 3000;
/** Jak dlouho po uzavření schůze ještě platí odkaz na projekci. */
export const PROJECTION_GRACE_MS = 24 * 60 * 60 * 1000;

export type VotingOption = { id: string; label_cs: string; label_en: string };

export type VotingSession = {
  id: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  starts_at: string | null;
  status: VotingSessionStatus;
  /** Důvod přerušení; jen u status = 'paused'. */
  pause_reason: string | null;
  /** Smí členové navrhovat body (CUST-001: výchozí false). */
  allow_member_proposals: boolean;
  /** VOT-008: upozornit nehlasující 24 h před koncem okna (CUST-001: výchozí false). */
  remind_non_voters: boolean;
  /** VOT-023: plné moci (výchozí false). */
  allow_proxies: boolean;
  quorum_required: number;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type VotingQuestion = {
  id: string;
  session_id: string;
  sort_order: number;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  question_type: QuestionType;
  options: VotingOption[];
  max_choices: number;
  is_secret: boolean;
  status: QuestionStatus;
  opened_at: string | null;
  closed_at: string | null;
  /** Číslo hlasovacího kola (opakované hlasování = 2+). */
  round_number: number;
  parent_question_id: string | null;
  proposed_by: string | null;
  /** Jméno navrhovatele z řad členů (doplňuje server). */
  proposer_name?: string | null;
  annulled_reason: string | null;
  annulled_at: string | null;
  /** VOT-007: plánované otevření / uzavření bodu (null = ručně). */
  opens_at: string | null;
  closes_at: string | null;
  /** VOT-026: smí člen změnit hlas do uzavření (jen veřejné hlasování). */
  allow_vote_change: boolean;
  /** VOT-037: rozhodnutí předsedy při rovnosti hlasů (id volby) a VOT-024: přílohy (odkazy na interní dokumenty). */
  tiebreak_option: string | null;
  attachments: VotingAttachment[];
  /** VOT-006: okruh hlasujících a počet oprávněných zapsaný při otevření. */
  audience_group: VotingGroup | null;
  eligible_snapshot: number | null;
  /** VOT-025: diskuze pod bodem. */
  discussion_enabled: boolean;
  /** VOT-029: navázaný úkol / položka kalendáře. */
  follow_up_task_id: string | null;
  follow_up_entry_id: string | null;
};

export type VotingAttachment = { document_id: string };
export const ATTACHMENTS_MAX = 10;

export const SESSION_COLUMNS = 'id, title_cs, title_en, description_cs, description_en, starts_at, status, pause_reason, allow_member_proposals, remind_non_voters, allow_proxies, quorum_required, closed_at, created_at, updated_at';
export const QUESTION_COLUMNS =
  'id, session_id, sort_order, title_cs, title_en, description_cs, description_en, question_type, options, max_choices, is_secret, status, opened_at, closed_at, round_number, parent_question_id, proposed_by, annulled_reason, annulled_at, opens_at, closes_at, allow_vote_change, tiebreak_option, attachments, audience_group, eligible_snapshot, discussion_enabled, follow_up_task_id, follow_up_entry_id';

export type Tally = {
  participants: number;
  ballots: number;
  counts: Record<string, number>;
  /** VOT-009: vítězové a počet kol pořadového hlasování (counts = poslední kolo). */
  ranked?: { winners: string[]; rounds: number };
};
export type NamedVote = { name: string; selected: string[] };

/** Výsledek bodu, jak ho vidí členové, projekce a zápis. */
export type QuestionResult = {
  tally: Tally;
  verdict: Verdict;
  winners: string[];
  quorumMet: boolean;
  /** VOT-037: hlasy se rovnají a rozhodnout může předseda (dokud není zapsáno rozhodnutí). */
  tied?: boolean;
  /** VOT-037: výsledek určil rozhodující hlas předsedy. */
  chairDecided?: boolean;
};

export function normalizeAttachments(raw: unknown): VotingAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: VotingAttachment[] = [];
  for (const item of raw) {
    const id = item && typeof item === 'object' ? (item as Record<string, unknown>).document_id : null;
    if (typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) && !out.some((a) => a.document_id === id)) out.push({ document_id: id });
    if (out.length >= ATTACHMENTS_MAX) break;
  }
  return out;
}

export function normalizeOptions(raw: unknown): VotingOption[] {
  if (!Array.isArray(raw)) return [];
  const out: VotingOption[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    if (typeof o.id !== 'string' || !OPTION_ID_RE.test(o.id)) continue;
    out.push({ id: o.id, label_cs: typeof o.label_cs === 'string' ? o.label_cs : '', label_en: typeof o.label_en === 'string' ? o.label_en : '' });
  }
  return out;
}

export function normalizeQuestion(row: Record<string, unknown>): VotingQuestion {
  return {
    ...(row as unknown as VotingQuestion),
    options: normalizeOptions(row.options),
    max_choices: Number(row.max_choices) || 1,
    opens_at: typeof row.opens_at === 'string' ? row.opens_at : null,
    closes_at: typeof row.closes_at === 'string' ? row.closes_at : null,
    allow_vote_change: row.allow_vote_change === true,
    tiebreak_option: typeof row.tiebreak_option === 'string' ? row.tiebreak_option : null,
    attachments: normalizeAttachments(row.attachments),
    audience_group: (VOTING_GROUPS as readonly string[]).includes(row.audience_group as string) ? (row.audience_group as VotingGroup) : null,
    eligible_snapshot: typeof row.eligible_snapshot === 'number' ? row.eligible_snapshot : null,
    discussion_enabled: row.discussion_enabled === true,
    follow_up_task_id: typeof row.follow_up_task_id === 'string' ? row.follow_up_task_id : null,
    follow_up_entry_id: typeof row.follow_up_entry_id === 'string' ? row.follow_up_entry_id : null,
  };
}

/** Je bod po konci svého časového okna (VOT-007)? Hlasy pak DB odmítne, i když ho cron ještě neuzavřel. */
export function windowExpired(q: Pick<VotingQuestion, 'closes_at'>, now = Date.now()): boolean {
  return !!q.closes_at && Date.parse(q.closes_at) <= now;
}

export function normalizeTally(raw: unknown): Tally {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const counts: Record<string, number> = {};
  if (r.counts && typeof r.counts === 'object') {
    for (const [k, v] of Object.entries(r.counts as Record<string, unknown>)) counts[k] = Number(v) || 0;
  }
  const base = { participants: Number(r.participants) || 0, ballots: Number(r.ballots) || 0, counts };
  if (!Array.isArray(r.rankings)) return base;
  const rankings = r.rankings.filter((x): x is string[] => Array.isArray(x)).map((x) => x.map(String));
  const runoff = instantRunoff(rankings.filter((x) => x[0] !== ABSTAIN));
  const abstain = rankings.filter((x) => x[0] === ABSTAIN).length;
  return { ...base, counts: { ...runoff.counts, ...(abstain ? { [ABSTAIN]: abstain } : {}) }, ranked: { winners: runoff.winners, rounds: runoff.rounds } };
}

/**
 * Vyřazovací hlasování podle pořadí (VOT-009): v každém kole se sčítá nejvyšší dosud nevyřazená preference.
 * Vyhrává nadpoloviční většina nevyčerpaných lístků, jinak vypadne nejslabší. Shoda všech zbývajících = remíza.
 */
export function instantRunoff(ballots: string[][]): { winners: string[]; rounds: number; counts: Record<string, number> } {
  let active = [...new Set(ballots.flat())];
  for (let round = 1; active.length; round++) {
    const counts: Record<string, number> = Object.fromEntries(active.map((id) => [id, 0]));
    let total = 0;
    for (const ballot of ballots) {
      const first = ballot.find((id) => id in counts);
      if (first) {
        counts[first]++;
        total++;
      }
    }
    const values = Object.values(counts);
    const max = Math.max(...values);
    const min = Math.min(...values);
    if (max * 2 > total) return { winners: active.filter((id) => counts[id] === max), rounds: round, counts };
    if (max === min) return { winners: [...active].sort(), rounds: round, counts };
    active = active.filter((id) => counts[id] > min);
  }
  return { winners: [], rounds: 0, counts: {} };
}

/** Volby bodu v pořadí zobrazení (včetně „Zdržel se“ na konci). Popisky Pro / Proti / Zdržel se dodá slovník. */
export function choiceIds(q: Pick<VotingQuestion, 'question_type' | 'options'>): string[] {
  const base = q.question_type === 'yes_no_abstain' ? [YES, NO] : q.options.map((o) => o.id);
  return [...base, ABSTAIN];
}

export function choiceLabel(
  id: string,
  q: Pick<VotingQuestion, 'options'>,
  lang: Lang,
  fixed: { yes: string; no: string; abstain: string },
): string {
  if (id === YES) return fixed.yes;
  if (id === NO) return fixed.no;
  if (id === ABSTAIN) return fixed.abstain;
  const o = q.options.find((x) => x.id === id);
  if (!o) return id;
  return (lang === 'en' ? o.label_en || o.label_cs : o.label_cs || o.label_en) || id;
}

/**
 * Verdikt bodu (VOT-004):
 * - méně hlasujících než kvórum → neusnášeníschopné,
 * - Ano/Ne/Zdržel se: schváleno, když „Pro“ získá nadpoloviční většinu odevzdaných hlasů (zdržení se počítá jako „ne-pro“),
 * - volba z možností: vítěz je možnost s nejvíce hlasy, při shodě nerozhodně (u výběru více možností se shoda nehodnotí).
 */
export function computeResult(
  q: Pick<VotingQuestion, 'question_type' | 'options'> & { tiebreak_option?: string | null },
  tally: Tally,
  quorumRequired: number,
): QuestionResult {
  const quorumMet = tally.participants >= Math.max(0, quorumRequired);
  if (!quorumMet) return { tally, verdict: 'inquorate', winners: [], quorumMet };
  const tiebreak = q.tiebreak_option ?? null;
  if (q.question_type === 'yes_no_abstain') {
    const yes = tally.counts[YES] ?? 0;
    const no = tally.counts[NO] ?? 0;
    // Rovnost Pro a Proti (VOT-037): rozhoduje hlas předsedy, jinak platí běžné pravidlo (nadpoloviční většina).
    if (yes > 0 && yes === no) {
      if (tiebreak === YES || tiebreak === NO) return { tally, verdict: tiebreak === YES ? 'approved' : 'rejected', winners: tiebreak === YES ? [YES] : [], quorumMet, chairDecided: true };
      return { tally, verdict: 'rejected', winners: [], quorumMet, tied: true };
    }
    return { tally, verdict: yes * 2 > tally.ballots ? 'approved' : 'rejected', winners: yes * 2 > tally.ballots ? [YES] : [], quorumMet };
  }
  if (q.question_type === 'ranked') {
    const winners = tally.ranked?.winners ?? [];
    if (!winners.length) return { tally, verdict: 'no_votes', winners, quorumMet };
    if (winners.length === 1) return { tally, verdict: 'decided', winners, quorumMet };
    if (tiebreak && winners.includes(tiebreak)) return { tally, verdict: 'decided', winners: [tiebreak], quorumMet, chairDecided: true };
    return { tally, verdict: 'tie', winners, quorumMet, tied: true };
  }
  const scores = q.options.map((o) => ({ id: o.id, n: tally.counts[o.id] ?? 0 }));
  const max = Math.max(0, ...scores.map((s) => s.n));
  if (max === 0) return { tally, verdict: 'no_votes', winners: [], quorumMet };
  const winners = scores.filter((s) => s.n === max).map((s) => s.id);
  if (winners.length > 1 && q.question_type === 'single_choice') {
    if (tiebreak && winners.includes(tiebreak)) return { tally, verdict: 'decided', winners: [tiebreak], quorumMet, chairDecided: true };
    return { tally, verdict: 'tie', winners, quorumMet, tied: true };
  }
  return { tally, verdict: 'decided', winners, quorumMet };
}

/** Kvórum bodu: u omezeného okruhu většina z oprávněných (jen když schůze kvórum vyžaduje). */
export function questionQuorum(q: { audience_group?: string | null; eligible_snapshot?: number | null }, sessionQuorum: number): number {
  if (!q.audience_group) return sessionQuorum;
  return sessionQuorum > 0 ? majorityQuorum(q.eligible_snapshot ?? 0) : 0;
}

/** Volby, ze kterých smí předseda rozhodnout (VOT-037); prázdné, když se nejedná o rovnost. */
export function tiebreakChoices(q: Pick<VotingQuestion, 'question_type' | 'options'>, result: QuestionResult | null): string[] {
  if (!result?.tied) return [];
  return q.question_type === 'yes_no_abstain' ? [YES, NO] : result.winners;
}

/** Výchozí kvórum: nadpoloviční většina členů s hlasovacím právem (VOT-004). */
export function majorityQuorum(eligible: number): number {
  return eligible > 0 ? Math.floor(eligible / 2) + 1 : 0;
}

/** Platí odkaz na projekci? Koncept a probíhající schůze ano, uzavřená ještě 24 h, archivovaná ne. */
export function projectionIsLive(s: Pick<VotingSession, 'status' | 'closed_at'>, now = Date.now()): boolean {
  if (s.status === 'draft' || s.status === 'active' || s.status === 'paused') return true;
  if (s.status === 'closed') return !!s.closed_at && new Date(s.closed_at).getTime() + PROJECTION_GRACE_MS > now;
  return false;
}

export function projectionPath(lang: Lang, token: string): string {
  return `/${lang}/hlasovani/projekce/${token}`;
}

/** Nový id volby (klient i server): krátký, malá písmena a číslice, nikdy rezervované yes/no/abstain. */
export function newOptionId(): string {
  let id = '';
  while (!OPTION_ID_RE.test(id) || (RESERVED_OPTION_IDS as readonly string[]).includes(id)) {
    id = Math.random().toString(36).slice(2, 10);
  }
  return id;
}

// ---------------------------------------------------------------------------
// Datové tvary API
// ---------------------------------------------------------------------------

/** Bod, jak ho vidí člen v hlasovací kabině. Výsledky jen u uzavřeného bodu. */
export type MemberQuestionView = Omit<VotingQuestion, 'session_id'> & {
  /** VOT-024: přílohy s názvy dokumentů (stažení přes /api/members/documents/[id]/download). */
  attachment_docs: { id: string; title_cs: string; title_en: string }[];
  has_voted: boolean;
  /** VOT-006: patřím do okruhu tohoto bodu. */
  can_vote: boolean;
  /** VOT-023: za které zmocnitele už jsem u bodu hlasoval. */
  proxy_voted: string[];
  participants: number;
  result: QuestionResult | null;
  /** Jmenovité hlasy jen u uzavřeného veřejného hlasování (VOT-003). */
  named_votes: NamedVote[] | null;
};

export type MemberVotingPayload = {
  eligible: boolean;
  eligibleCount: number;
  session: VotingSession | null;
  questions: MemberQuestionView[];
  /** VOT-023: koho zastupuji a zda jsem svůj hlas předal. */
  proxies?: { id: string; name: string }[];
  proxy_granted?: boolean;
};

/** Data 16:9 projekce. Průběžné výsledky se nikdy neposílají, jen počet hlasujících. */
export type ProjectionQuestion = Pick<
  VotingQuestion,
  'id' | 'sort_order' | 'title_cs' | 'title_en' | 'description_cs' | 'description_en' | 'question_type' | 'options' | 'max_choices' | 'is_secret' | 'status' | 'closes_at'
> & { participants: number; result: QuestionResult | null; round_number: number; proposer_name: string | null; annulled_reason: string | null };

export type ProjectionPayload = {
  session: Pick<VotingSession, 'title_cs' | 'title_en' | 'status' | 'pause_reason' | 'quorum_required' | 'starts_at'>;
  eligibleCount: number;
  question: ProjectionQuestion | null;
  agenda: { id: string; title_cs: string; title_en: string; status: QuestionStatus }[];
  serverTime: string;
};

/** Návrh bodu od člena (voting_member_proposals), jak ho vidí člen i správce. */
export const PROPOSAL_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];
export type MemberProposal = {
  id: string;
  session_id: string;
  title_cs: string;
  description_cs: string | null;
  question_type: QuestionType;
  options: VotingOption[];
  max_choices: number;
  is_secret: boolean;
  status: ProposalStatus;
  rejection_reason: string | null;
  approved_question_id: string | null;
  created_at: string;
  reviewed_at: string | null;
  /** Jen pro správce. */
  proposer_name?: string;
};
export const PROPOSAL_COLUMNS = 'id, session_id, proposed_by, title_cs, description_cs, question_type, options, max_choices, is_secret, status, rejection_reason, approved_question_id, created_at, reviewed_at';

/** Okamžik, kdy byl bod uzavřen nebo zrušen (pro výběr „posledního“ bodu na projekci). */
export function concludedAt(q: Pick<VotingQuestion, 'closed_at' | 'annulled_at'>): number {
  return Math.max(q.closed_at ? Date.parse(q.closed_at) : 0, q.annulled_at ? Date.parse(q.annulled_at) : 0);
}
