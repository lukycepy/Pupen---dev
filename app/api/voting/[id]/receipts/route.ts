import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { assertEligible, votingErrorResponse } from '@/lib/voting/member-api';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET – seznam anonymizovaných započítaných lístků tajného hlasování (receipt hashe, seřazené).
 * Během hlasování jen hashe (ověření započtení); po uzavření i volby (nezávislé přepočítání).
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const moduleBlocked = await moduleApiGuard(req, 'hlasovani');
  if (moduleBlocked) return moduleBlocked;
  try {
    const { user } = await requireMember(req);
    const { id } = await ctx.params;
    const supabase = getServerSupabase();
    await assertEligible(supabase, id, user.id);
    const v = await supabase.from('formal_votes').select('is_secret, status').eq('id', id).maybeSingle();
    if (!v.data) return NextResponse.json({ error: 'VOTE_NOT_FOUND' }, { status: 404 });
    if (!v.data.is_secret) return NextResponse.json({ ok: true, secret: false, receipts: [] });
    const closed = v.data.status === 'closed';
    const res = await supabase.from('voting_ballots').select('receipt_hash, option_ids, ranked_order, abstain, weight').eq('poll_id', id).order('receipt_hash').limit(5000);
    if (res.error) throw res.error;
    const receipts = (res.data || []).map((b) =>
      closed ? { hash: b.receipt_hash, options: b.option_ids, ranked: b.ranked_order, abstain: b.abstain, weight: b.weight } : { hash: b.receipt_hash },
    );
    return NextResponse.json({ ok: true, secret: true, closed, receipts }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return votingErrorResponse(error);
  }
}
