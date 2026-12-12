import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { autoCloseExpired, getTally, voteWindowState, type FormalVoteRow } from '@/lib/voting/votes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET – data pro projekční režim (valná hromada): průběžná účast a kvórum; rozložení hlasů
 * až po uzavření (během hlasování se neukazuje, aby projekce neovlivňovala hlasující).
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireModulePermission(req, 'voting', 'view');
    const { id } = await ctx.params;
    const supabase = getServerSupabase();
    await autoCloseExpired(supabase);
    const v = await supabase.from('formal_votes').select('*').eq('id', id).maybeSingle();
    if (!v.data) return NextResponse.json({ error: 'VOTE_NOT_FOUND' }, { status: 404 });
    const vote = v.data as FormalVoteRow;
    const tally = vote.status === 'published' ? await getTally(supabase, id) : vote.result;
    const closed = vote.status === 'closed' || vote.status === 'cancelled';
    return NextResponse.json(
      {
        ok: true,
        vote: { id: vote.id, title: vote.title, title_en: vote.title_en, body: vote.body, status: vote.status, state: voteWindowState(vote), starts_at: vote.starts_at, ends_at: vote.ends_at, is_secret: vote.is_secret, vote_type: vote.vote_type, options: vote.options, quorum_type: vote.quorum_type, quorum_value: vote.quorum_value },
        participation: tally ? { eligible: tally.eligible, participation: tally.participation, ballots: tally.ballots, quorum_required: tally.quorum_required, quorum_met: tally.quorum_met, abstained: tally.abstained ?? null, not_voted: tally.not_voted ?? null } : null,
        results: closed && tally ? { counts: tally.counts, first_choice: tally.first_choice ?? null, leader: tally.leader, passed: tally.passed, tie: tally.tie } : null,
        serverTime: new Date().toISOString(),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error';
    return NextResponse.json({ error: message }, { status: message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500 });
  }
}
