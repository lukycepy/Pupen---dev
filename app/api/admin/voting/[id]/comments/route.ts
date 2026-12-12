import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** GET – diskuze k hlasování (moderace). */
export async function GET(req: Request, ctx: Ctx) {
  try {
    await requireModulePermission(req, 'voting', 'view');
    const { id } = await ctx.params;
    const res = await getServerSupabase().from('formal_vote_comments').select('id, created_at, author_name, body, deleted_at, deleted_by_email').eq('vote_id', id).order('created_at').limit(1000);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, comments: res.data || [] });
  } catch (e) {
    const m = e instanceof Error ? e.message : 'Error';
    return NextResponse.json({ error: m }, { status: m === 'Unauthorized' ? 401 : m === 'Forbidden' ? 403 : 500 });
  }
}

/** DELETE ?commentId= – skrytí příspěvku (záznam zůstává pro audit). */
export async function DELETE(req: Request, ctx: Ctx) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await ctx.params;
    const commentId = String(new URL(req.url).searchParams.get('commentId') || '');
    const up = await getServerSupabase().from('formal_vote_comments').update({ deleted_at: new Date().toISOString(), deleted_by_email: user.email || null }).eq('id', commentId).eq('vote_id', id);
    if (up.error) throw up.error;
    await writeAdminAudit({ adminEmail: user.email, action: 'FORMAL_VOTE_COMMENT_HIDE', targetId: id, details: { commentId } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const m = e instanceof Error ? e.message : 'Error';
    return NextResponse.json({ error: m }, { status: m === 'Unauthorized' ? 401 : m === 'Forbidden' ? 403 : 500 });
  }
}
