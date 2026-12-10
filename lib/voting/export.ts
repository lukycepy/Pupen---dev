import type { SupabaseClient } from '@supabase/supabase-js';
import { ballotsFingerprint, effectiveProxyRules, getTally, getVoteSettings, loadProfileNames, type FormalVoteRow } from '@/lib/voting/votes';
import { buildVoteResultPdf } from '@/lib/voting/pdf';

/** Načte vše potřebné pro detail/PDF hlasování (hlasy a plné moci se jmény). */
export async function loadVoteDetail(supabase: SupabaseClient, voteId: string) {
  const voteRes = await supabase.from('formal_votes').select('*').eq('id', voteId).maybeSingle();
  if (voteRes.error) throw voteRes.error;
  const vote = voteRes.data as FormalVoteRow | null;
  if (!vote) return null;

  const [ballotsRes, proxiesRes, settings, tally, eligibleRes] = await Promise.all([
    supabase.from('formal_vote_ballots').select('id, voter_id, option_key, weight, represented_user_ids, cast_at').eq('vote_id', voteId).order('cast_at', { ascending: true }),
    supabase.from('formal_vote_proxies').select('id, grantor_id, proxy_id, created_at, revoked_at').eq('vote_id', voteId).order('created_at', { ascending: true }),
    getVoteSettings(supabase),
    vote.status === 'draft' ? Promise.resolve(null) : getTally(supabase, voteId),
    supabase.from('formal_vote_eligible').select('user_id').eq('vote_id', voteId),
  ]);
  const ballots = (ballotsRes.data || []) as Array<{ id: string; voter_id: string; option_key: string; weight: number; represented_user_ids: string[]; cast_at: string }>;
  const proxies = (proxiesRes.data || []) as Array<{ id: string; grantor_id: string; proxy_id: string; created_at: string; revoked_at: string | null }>;
  const names = await loadProfileNames(supabase, [
    ...ballots.flatMap((b) => [b.voter_id, ...(b.represented_user_ids || [])]),
    ...proxies.flatMap((p) => [p.grantor_id, p.proxy_id]),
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
    fingerprint: ballotsFingerprint(ballots),
  };
}

export async function buildVotePdfFromDetail(detail: NonNullable<Awaited<ReturnType<typeof loadVoteDetail>>>, generatedBy: string) {
  const v = detail.vote;
  const optLabel = (k: string) => v.options.find((o) => o.key === k)?.label || k;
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
    ballots: detail.ballots.map((b) => ({ voterName: b.voterName, option: optLabel(b.option_key), weight: b.weight, representedNames: b.representedNames, castAt: b.cast_at })),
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
