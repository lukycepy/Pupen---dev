import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildVotePdfFromDetail, loadVoteDetail, pdfFileName } from '@/lib/voting/export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireModulePermission(req, 'voting', 'view');
    const { id } = await ctx.params;
    const supabase = getServerSupabase();
    const detail = await loadVoteDetail(supabase, id);
    if (!detail) return NextResponse.json({ error: 'VOTE_NOT_FOUND' }, { status: 404 });
    const pdf = await buildVotePdfFromDetail(detail, user.email || 'admin');
    await supabase.from('formal_vote_audit').insert([{ vote_id: id, actor_id: user.id, actor_email: user.email, action: 'pdf_exported', details: { fingerprint: detail.fingerprint } }]);
    return new Response(new Uint8Array(pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${pdfFileName(detail.vote)}"`,
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error';
    return NextResponse.json({ error: message }, { status: message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500 });
  }
}
