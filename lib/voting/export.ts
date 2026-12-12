import type { SupabaseClient } from '@supabase/supabase-js';
import { ballotsFingerprint, effectiveProxyRules, getTally, getVoteSettings, loadProfileNames, type FormalVoteRow } from '@/lib/voting/votes';
import { createHash } from 'node:crypto';
import { buildVoteResultPdf } from '@/lib/voting/pdf';

/** Načte vše potřebné pro detail/PDF hlasování (hlasy a plné moci se jmény). */
export async function loadVoteDetail(supabase: SupabaseClient, voteId: string) {
  const voteRes = await supabase.from('formal_votes').select('*').eq('id', voteId).maybeSingle();
  if (voteRes.error) throw voteRes.error;
  const vote = voteRes.data as FormalVoteRow | null;
  if (!vote) return null;

  const [ballotsRes, proxiesRes, settings, tally, eligibleRes, secretRes, participationRes] = await Promise.all([
    supabase.from('formal_vote_ballots').select('id, voter_id, option_key, option_keys, ranked_order, abstain, weight, represented_user_ids, cast_at').eq('vote_id', voteId).order('cast_at', { ascending: true }),
    supabase.from('formal_vote_proxies').select('id, grantor_id, proxy_id, created_at, revoked_at').eq('vote_id', voteId).order('created_at', { ascending: true }),
    getVoteSettings(supabase),
    vote.status === 'draft' ? Promise.resolve(null) : getTally(supabase, voteId),
    supabase.from('formal_vote_eligible').select('user_id').eq('vote_id', voteId),
    supabase.from('voting_ballots').select('receipt_hash, option_ids, ranked_order, abstain, weight, cast_at').eq('poll_id', voteId).order('receipt_hash'),
    supabase.from('voting_participation').select('user_id, voted_at, weight').eq('poll_id', voteId).order('voted_at'),
  ]);
  const ballots = (ballotsRes.data || []) as Array<{ id: string; voter_id: string; option_key: string; option_keys?: string[]; ranked_order?: string[]; abstain?: boolean; weight: number; represented_user_ids: string[]; cast_at: string }>;
  const secretBallots = (secretRes.data || []) as Array<{ receipt_hash: string; option_ids: string[]; ranked_order: string[]; abstain: boolean; weight: number; cast_at: string }>;
  const participation = (participationRes.data || []) as Array<{ user_id: string; voted_at: string; weight: number }>;
  const proxies = (proxiesRes.data || []) as Array<{ id: string; grantor_id: string; proxy_id: string; created_at: string; revoked_at: string | null }>;
  const names = await loadProfileNames(supabase, [
    ...ballots.flatMap((b) => [b.voter_id, ...(b.represented_user_ids || [])]),
    ...proxies.flatMap((p) => [p.grantor_id, p.proxy_id]),
    ...participation.map((p) => p.user_id),
  ]);
  const nameOf = (id: string) => names.get(id)?.name || `#${id.slice(0, 8)}`;
  return {
    vote,
    tally: tally || vote.result,
    settings,
    rules: effectiveProxyRules(vote, settings),
    eligibleCount: (eligibleRes.data || []).length,
    ballots: ballots.map((b) => ({ ...b, voterName: nameOf(b.voter_id), representedNames: (b.represented_user_ids || []).map(nameOf) })),
    proxies: proxies.map((p) => ({ ...p, grantorName: nameOf(p.grantor_id), proxyName: nameOf(p.proxy_id) })),
    // Tajné hlasování: otisk z anonymních lístků (receipt hashe + volby), jmenovitý seznam je prázdný.
    fingerprint: vote.is_secret
      ? createHash('sha256').update(secretBallots.map((b) => `${b.receipt_hash}|${(b.option_ids || []).join(',')}|${(b.ranked_order || []).join('>')}|${b.abstain ? 1 : 0}|${b.weight}`).join('\n')).digest('hex')
      : ballotsFingerprint(ballots),
    secretBallots,
    participants: participation.map((p) => ({ ...p, name: nameOf(p.user_id) })),
  };
}

export async function buildVotePdfFromDetail(detail: NonNullable<Awaited<ReturnType<typeof loadVoteDetail>>>, generatedBy: string) {
  const v = detail.vote;
  const optLabel = (k: string) => v.options.find((o) => o.key === k)?.label || k;
  const choiceLabel = (keys: string[] | undefined, ranked: string[] | undefined, abstain: boolean | undefined, fallback?: string) =>
    abstain && !(keys || []).includes('abstain')
      ? 'Zdržel/a se'
      : ranked && ranked.length
        ? ranked.map((k, i) => `${i + 1}. ${optLabel(k)}`).join(', ')
        : (keys && keys.length ? keys : fallback ? [fallback] : []).map(optLabel).join(', ');
  const tally = detail.tally || {
    eligible: detail.eligibleCount,
    ballots: 0,
    participation: 0,
    quorum_required: 0,
    quorum_met: false,
    counts: {},
    approval_option_key: v.approval_option_key,
    approval_weight: 0,
    leader: null,
    tie: false,
    passed: false,
    computed_at: new Date().toISOString(),
  };
  return buildVoteResultPdf({
    vote: v,
    tally,
    ballots: detail.ballots.map((b) => ({ voterName: b.voterName, option: choiceLabel(b.option_keys, b.ranked_order, b.abstain, b.option_key), weight: b.weight, representedNames: b.representedNames, castAt: b.cast_at })),
    receipts: detail.secretBallots.map((b) => ({ hash: b.receipt_hash, option: v.status === 'closed' ? choiceLabel(b.option_ids, b.ranked_order, b.abstain) : '—', weight: b.weight })),
    participantsCount: detail.participants.length,
    proxies: detail.proxies.map((p) => ({ grantorName: p.grantorName, proxyName: p.proxyName, createdAt: p.created_at, revokedAt: p.revoked_at })),
    fingerprint: detail.fingerprint,
    proxyRules: detail.rules,
    generatedBy,
  });
}

export function pdfFileName(vote: Pick<FormalVoteRow, 'title' | 'id'>) {
  const base = vote.title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').slice(0, 60) || vote.id;
  return `hlasovani_${base}.pdf`;
}
