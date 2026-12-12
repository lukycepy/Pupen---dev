import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export type VoteOption = { key: string; label: string; label_en?: string | null };
export type VoteBody = 'general_assembly' | 'board' | 'per_rollam';
export type VoteStatus = 'draft' | 'published' | 'closed' | 'cancelled';

export type FormalVoteRow = {
  id: string;
  created_at: string;
  updated_at: string;
  body: VoteBody;
  title: string;
  title_en: string | null;
  description: string | null;
  description_en: string | null;
  options: VoteOption[];
  approval_option_key: string | null;
  starts_at: string;
  ends_at: string;
  quorum_type: 'percent' | 'absolute' | 'none';
  quorum_value: number;
  approval_threshold: 'simple_majority' | 'two_thirds' | 'unanimous' | 'plurality';
  eligible_scope: 'members' | 'board' | 'team' | 'custom';
  eligible_user_ids: string[];
  eligible_role_id: string | null;
  is_secret: boolean;
  vote_type: VoteType;
  max_choices: number | null;
  allow_vote_change: boolean;
  discussion_enabled: boolean;
  attachments: VoteAttachment[];
  allow_proxy: boolean;
  proxy_deadline_hours: number | null;
  max_proxies_per_holder: number | null;
  status: VoteStatus;
  published_at: string | null;
  closed_at: string | null;
  result: VoteTally | null;
  created_by_email: string | null;
};

export type VoteType = 'single' | 'multiple' | 'ranked';
export type VoteAttachment = { label: string; url: string };

export type VoteTally = {
  eligible: number;
  ballots: number;
  participation: number;
  abstained?: number;
  not_voted?: number;
  first_choice?: Record<string, number> | null;
  vote_type?: VoteType;
  is_secret?: boolean;
  quorum_required: number;
  quorum_met: boolean;
  counts: Record<string, number>;
  approval_option_key: string | null;
  approval_weight: number;
  leader: string | null;
  tie: boolean;
  passed: boolean;
  computed_at: string;
};

export type VoteSettings = { proxy_deadline_hours: number; max_proxies_per_holder: number; proxies_enabled: boolean };

export const DEFAULT_OPTIONS: VoteOption[] = [
  { key: 'yes', label: 'Pro', label_en: 'For' },
  { key: 'no', label: 'Proti', label_en: 'Against' },
  { key: 'abstain', label: 'Zdržel/a se', label_en: 'Abstain' },
];

/** Známé chybové kódy SQL funkcí → HTTP status. */
const VOTE_ERRORS: Record<string, number> = {
  VOTE_NOT_FOUND: 404,
  VOTE_NOT_OPEN: 409,
  VOTE_NOT_STARTED: 409,
  VOTE_ENDED: 409,
  VOTE_NOT_ELIGIBLE: 403,
  VOTE_INVALID_OPTION: 400,
  VOTE_DELEGATED: 409,
  VOTE_ALREADY_CAST: 409,
  VOTE_NOT_DRAFT: 409,
  VOTE_WINDOW_IN_PAST: 400,
  VOTE_NO_ELIGIBLE: 400,
  PROXY_NOT_ALLOWED: 409,
  PROXY_DEADLINE_PASSED: 409,
  PROXY_SELF: 400,
  PROXY_TARGET_NOT_ELIGIBLE: 400,
  PROXY_HOLDER_CANNOT_DELEGATE: 409,
  PROXY_TARGET_DELEGATED: 409,
  PROXY_LIMIT_REACHED: 409,
  PROXY_GRANTOR_ALREADY_VOTED: 409,
  PROXY_HOLDER_ALREADY_VOTED: 409,
  VOTE_TOO_MANY_CHOICES: 400,
  VOTE_RECEIPT_INVALID: 400,
};

export function mapVoteError(error: unknown): { code: string; status: number } | null {
  const msg = String((error as { message?: unknown })?.message || error || '');
  const code = Object.keys(VOTE_ERRORS).find((k) => msg.includes(k));
  return code ? { code, status: VOTE_ERRORS[code] } : null;
}

export async function getVoteSettings(supabase: SupabaseClient): Promise<VoteSettings> {
  let res = await supabase.from('formal_vote_settings').select('proxy_deadline_hours, max_proxies_per_holder, proxies_enabled').eq('id', 1).maybeSingle();
  if (res.error) res = await supabase.from('formal_vote_settings').select('proxy_deadline_hours, max_proxies_per_holder').eq('id', 1).maybeSingle();
  const d = (res.data || {}) as { proxy_deadline_hours?: number; max_proxies_per_holder?: number; proxies_enabled?: boolean };
  return {
    proxy_deadline_hours: Number(d.proxy_deadline_hours ?? 24),
    max_proxies_per_holder: Number(d.max_proxies_per_holder ?? 2),
    proxies_enabled: d.proxies_enabled === true,
  };
}

export function effectiveProxyRules(vote: Pick<FormalVoteRow, 'proxy_deadline_hours' | 'max_proxies_per_holder' | 'starts_at'>, settings: VoteSettings) {
  const deadlineHours = vote.proxy_deadline_hours ?? settings.proxy_deadline_hours;
  const maxProxies = vote.max_proxies_per_holder ?? settings.max_proxies_per_holder;
  const deadline = new Date(new Date(vote.starts_at).getTime() - deadlineHours * 3600_000).toISOString();
  return { deadlineHours, maxProxies, deadline };
}

export function voteWindowState(vote: Pick<FormalVoteRow, 'status' | 'starts_at' | 'ends_at'>, now = Date.now()) {
  if (vote.status !== 'published') return vote.status;
  if (now < new Date(vote.starts_at).getTime()) return 'upcoming' as const;
  if (now >= new Date(vote.ends_at).getTime()) return 'ended' as const;
  return 'open' as const;
}

/** Hlasování po skončení okna uzavře (uloží výsledek) – líně při čtení. */
export async function autoCloseExpired(supabase: SupabaseClient) {
  const res = await supabase.from('formal_votes').select('id').eq('status', 'published').lte('ends_at', new Date().toISOString()).limit(20);
  for (const row of res.data || []) {
    await supabase.rpc('formal_vote_close', { p_vote_id: row.id, p_actor_id: null, p_actor_email: 'system:auto', p_cancel: false });
  }
}

export async function getTally(supabase: SupabaseClient, voteId: string): Promise<VoteTally | null> {
  const res = await supabase.rpc('formal_vote_tally', { p_vote_id: voteId });
  if (res.error) throw res.error;
  return (res.data as VoteTally) || null;
}

export function normalizeOptions(input: unknown): VoteOption[] | null {
  if (!Array.isArray(input)) return null;
  const seen = new Set<string>();
  const out: VoteOption[] = [];
  for (const raw of input) {
    const o = (raw || {}) as Record<string, unknown>;
    const label = String(o.label || '').trim().slice(0, 120);
    if (!label) continue;
    let key = String(o.key || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
    if (!key) key = `opt${out.length + 1}`;
    if (seen.has(key)) key = `${key}_${out.length + 1}`;
    seen.add(key);
    out.push({ key, label, label_en: o.label_en ? String(o.label_en).trim().slice(0, 120) : null });
  }
  return out.length >= 2 && out.length <= 20 ? out : null;
}

export async function loadProfileNames(supabase: SupabaseClient, ids: string[]) {
  const uniq = Array.from(new Set(ids.filter(Boolean)));
  const map = new Map<string, { name: string; email: string | null }>();
  for (let i = 0; i < uniq.length; i += 200) {
    const res = await supabase.from('profiles').select('id, first_name, last_name, email').in('id', uniq.slice(i, i + 200));
    for (const p of (res.data || []) as Array<{ id: string; first_name?: string | null; last_name?: string | null; email?: string | null }>) {
      const name = `${p.first_name || ''} ${p.last_name || ''}`.trim() || p.email || p.id.slice(0, 8);
      map.set(p.id, { name, email: p.email || null });
    }
  }
  return map;
}

/** Otisk hlasů pro auditní export (pořadí podle času odevzdání). */
export function ballotsFingerprint(ballots: Array<{ id: string; voter_id: string; option_key: string; weight: number; cast_at: string }>) {
  const canonical = ballots
    .slice()
    .sort((a, b) => a.cast_at.localeCompare(b.cast_at) || a.id.localeCompare(b.id))
    .map((b) => `${b.id}|${b.voter_id}|${b.option_key}|${b.weight}|${b.cast_at}`)
    .join('\n');
  return createHash('sha256').update(canonical).digest('hex');
}

export function hashIp(ip: string | null | undefined) {
  if (!ip) return null;
  const salt = process.env.TICKET_SIGNING_SECRET || process.env.CRON_SECRET || 'pupen';
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex').slice(0, 32);
}

export const BODY_LABELS: Record<VoteBody, { cs: string; en: string }> = {
  general_assembly: { cs: 'Členská schůze', en: 'General assembly' },
  board: { cs: 'Výbor', en: 'Board' },
  per_rollam: { cs: 'Per rollam', en: 'Per rollam' },
};

export const THRESHOLD_LABELS: Record<FormalVoteRow['approval_threshold'], { cs: string; en: string }> = {
  simple_majority: { cs: 'Nadpoloviční většina odevzdaných hlasů', en: 'Simple majority of votes cast' },
  two_thirds: { cs: 'Dvoutřetinová většina odevzdaných hlasů', en: 'Two-thirds majority of votes cast' },
  unanimous: { cs: 'Jednomyslně', en: 'Unanimous' },
  plurality: { cs: 'Nejvíce hlasů (relativní většina)', en: 'Plurality' },
};

/**
 * Kryptografický receipt tajného hlasu: SHA-256(náhodný salt ‖ hlasování ‖ volby ‖ čas).
 * Salt se nikde neukládá, takže z hashe nelze volbu zpětně odvodit; volič si hash ověří
 * v seznamu anonymizovaných započítaných lístků.
 */
export function buildReceiptHash(voteId: string, choice: { options: string[]; ranked: string[]; abstain: boolean }, at = new Date()) {
  const salt = randomBytes(32).toString('hex');
  const canonical = JSON.stringify({ v: voteId, o: [...choice.options].sort(), r: choice.ranked, a: choice.abstain, t: at.toISOString() });
  return createHash('sha256').update(`${salt}|${canonical}`).digest('hex');
}

export const VOTE_TYPE_LABELS: Record<VoteType, { cs: string; en: string }> = {
  single: { cs: 'Jedna volba', en: 'Single choice' },
  multiple: { cs: 'Více voleb', en: 'Multiple choice' },
  ranked: { cs: 'Prioritní pořadí (Borda)', en: 'Ranked (Borda count)' },
};
