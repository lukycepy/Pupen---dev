import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { effectiveProxyRules, getVoteSettings, loadProfileNames, type FormalVoteRow } from '@/lib/voting/votes';
import { assertEligible, votingErrorResponse } from '@/lib/voting/member-api';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – oprávnění voliči, kterým lze udělit plnou moc (jen jména, bez e-mailů), s volnou kapacitou. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const moduleBlocked = await moduleApiGuard(req, 'hlasovani');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user } = await requireMember(req);
    const { id } = await ctx.params;
    const supabase = getServerSupabase();
    await assertEligible(supabase, id, user.id);
    const [voteRes, settings, elig, proxies] = await Promise.all([
      supabase.from('formal_votes').select('id, starts_at, proxy_deadline_hours, max_proxies_per_holder').eq('id', id).maybeSingle(),
      getVoteSettings(supabase),
      supabase.from('formal_vote_eligible').select('user_id').eq('vote_id', id),
      supabase.from('formal_vote_proxies').select('grantor_id, proxy_id').eq('vote_id', id).is('revoked_at', null),
    ]);
    if (!voteRes.data) return NextResponse.json({ error: 'VOTE_NOT_FOUND' }, { status: 404 });
    const rules = effectiveProxyRules(voteRes.data as Pick<FormalVoteRow, 'starts_at' | 'proxy_deadline_hours' | 'max_proxies_per_holder'>, settings);
    const active = (proxies.data || []) as Array<{ grantor_id: string; proxy_id: string }>;
    const delegated = new Set(active.map((p) => p.grantor_id));
    const heldCount = new Map<string, number>();
    for (const p of active) if (p.grantor_id !== user.id) heldCount.set(p.proxy_id, (heldCount.get(p.proxy_id) || 0) + 1);
    const ids = ((elig.data || []) as Array<{ user_id: string }>).map((r) => r.user_id).filter((u) => u !== user.id);
    const names = await loadProfileNames(supabase, ids);
    const candidates = ids
      .map((uid) => ({
        id: uid,
        name: names.get(uid)?.name || '—',
        available: !delegated.has(uid) && (heldCount.get(uid) || 0) < rules.maxProxies,
        held: heldCount.get(uid) || 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'cs'));
    return NextResponse.json({ ok: true, candidates, maxProxies: rules.maxProxies });
  } catch (error) {
    return votingErrorResponse(error);
  }
}
