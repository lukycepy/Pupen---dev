import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { autoCloseExpired, effectiveProxyRules, getTally, getVoteSettings, loadProfileNames, voteWindowState, type FormalVoteRow } from '@/lib/voting/votes';
import { votingErrorResponse } from '@/lib/voting/member-api';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – hlasování, v nichž je přihlášený člen oprávněným voličem (vč. průběžného kvóra a vlastního stavu). */
export async function GET(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'hlasovani');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user } = await requireMember(req);
    const supabase = getServerSupabase();
    await autoCloseExpired(supabase);

    const elig = await supabase.from('formal_vote_eligible').select('vote_id').eq('user_id', user.id);
    if (elig.error) throw elig.error;
    const ids = (elig.data || []).map((r) => String(r.vote_id));
    if (!ids.length) return NextResponse.json({ ok: true, votes: [] });

    const [votesRes, settings, myBallots, myGrants, held] = await Promise.all([
      supabase.from('formal_votes').select('*').in('id', ids).in('status', ['published', 'closed', 'cancelled']).order('starts_at', { ascending: false }),
      getVoteSettings(supabase),
      supabase.from('formal_vote_ballots').select('vote_id, option_key, weight, cast_at').eq('voter_id', user.id).in('vote_id', ids),
      supabase.from('formal_vote_proxies').select('vote_id, proxy_id, created_at').eq('grantor_id', user.id).is('revoked_at', null).in('vote_id', ids),
      supabase.from('formal_vote_proxies').select('vote_id, grantor_id').eq('proxy_id', user.id).is('revoked_at', null).in('vote_id', ids),
    ]);
    if (votesRes.error) throw votesRes.error;
    const votes = (votesRes.data || []) as FormalVoteRow[];
    const names = await loadProfileNames(supabase, [
      ...((myGrants.data || []) as Array<{ proxy_id: string }>).map((g) => g.proxy_id),
      ...((held.data || []) as Array<{ grantor_id: string }>).map((h) => h.grantor_id),
    ]);

    const out = [];
    for (const v of votes) {
      const state = voteWindowState(v);
      const rules = effectiveProxyRules(v, settings);
      const ballot = (myBallots.data || []).find((b) => b.vote_id === v.id) || null;
      const grant = ((myGrants.data || []) as Array<{ vote_id: string; proxy_id: string; created_at: string }>).find((g) => g.vote_id === v.id) || null;
      const representing = ((held.data || []) as Array<{ vote_id: string; grantor_id: string }>).filter((h) => h.vote_id === v.id).map((h) => ({ id: h.grantor_id, name: names.get(h.grantor_id)?.name || '—' }));
      const tally = v.status === 'published' ? await getTally(supabase, v.id) : v.result;
      const proxyOpen = v.status === 'published' && v.allow_proxy && Date.now() <= new Date(rules.deadline).getTime();
      out.push({
        id: v.id,
        body: v.body,
        title: v.title,
        title_en: v.title_en,
        description: v.description,
        description_en: v.description_en,
        options: v.options,
        starts_at: v.starts_at,
        ends_at: v.ends_at,
        status: v.status,
        state,
        quorum_type: v.quorum_type,
        quorum_value: v.quorum_value,
        approval_threshold: v.approval_threshold,
        approval_option_key: v.approval_option_key,
        allow_proxy: v.allow_proxy,
        proxy_deadline: rules.deadline,
        proxy_deadline_hours: rules.deadlineHours,
        max_proxies: rules.maxProxies,
        proxy_open: proxyOpen,
        tally,
        my_ballot: ballot,
        my_proxy: grant ? { id: grant.proxy_id, name: names.get(grant.proxy_id)?.name || '—', created_at: grant.created_at } : null,
        representing,
        can_vote: state === 'open' && !ballot && !grant,
      });
    }
    return NextResponse.json({ ok: true, votes: out });
  } catch (error) {
    return votingErrorResponse(error);
  }
}
