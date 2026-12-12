import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildVotePdfFromDetail, loadVoteDetail, pdfFileName } from '@/lib/voting/export';
import { assertEligible, votingErrorResponse } from '@/lib/voting/member-api';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – PDF protokol uzavřeného hlasování pro oprávněné voliče. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const moduleBlocked = await moduleApiGuard(req, 'hlasovani');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user } = await requireMember(req);
    const { id } = await ctx.params;
    const supabase = getServerSupabase();
    await assertEligible(supabase, id, user.id);
    const detail = await loadVoteDetail(supabase, id);
    if (!detail) return NextResponse.json({ error: 'VOTE_NOT_FOUND' }, { status: 404 });
    if (detail.vote.status !== 'closed') return NextResponse.json({ error: 'VOTE_NOT_CLOSED' }, { status: 409 });
    const pdf = await buildVotePdfFromDetail(detail, user.email || 'member');
    return new Response(new Uint8Array(pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${pdfFileName(detail.vote)}"`,
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    return votingErrorResponse(error);
  }
}
