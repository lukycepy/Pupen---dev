import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { rateLimit } from '@/lib/rate-limit';
import { assertEligible, votingErrorResponse } from '@/lib/voting/member-api';
import { loadProfileNames } from '@/lib/voting/votes';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

async function discussionVote(supabase: ReturnType<typeof getServerSupabase>, id: string) {
  const v = await supabase.from('formal_votes').select('id, discussion_enabled, status').eq('id', id).maybeSingle();
  if (!v.data) throw new Error('VOTE_NOT_FOUND');
  if (!v.data.discussion_enabled) throw Object.assign(new Error('Forbidden'), { code: 'DISCUSSION_DISABLED' });
  return v.data;
}

/** GET – diskuzní vlákno k hlasovacímu bodu (jen oprávnění voliči, jen když je diskuze zapnutá). */
export async function GET(req: Request, ctx: Ctx) {
  const moduleBlocked = await moduleApiGuard(req, 'hlasovani');
  if (moduleBlocked) return moduleBlocked;
  try {
    const { user } = await requireMember(req);
    const { id } = await ctx.params;
    const supabase = getServerSupabase();
    await discussionVote(supabase, id);
    await assertEligible(supabase, id, user.id);
    const res = await supabase.from('formal_vote_comments').select('id, created_at, user_id, author_name, body, deleted_at').eq('vote_id', id).order('created_at', { ascending: true }).limit(500);
    if (res.error) throw res.error;
    return NextResponse.json({
      ok: true,
      comments: (res.data || []).map((c) => ({ id: c.id, created_at: c.created_at, author: c.author_name || '—', mine: c.user_id === user.id, body: c.deleted_at ? null : c.body, deleted: !!c.deleted_at })),
    });
  } catch (error) {
    return votingErrorResponse(error);
  }
}

/** POST { body } – nový příspěvek (do uzavření hlasování). */
export async function POST(req: Request, ctx: Ctx) {
  const moduleBlocked = await moduleApiGuard(req, 'hlasovani');
  if (moduleBlocked) return moduleBlocked;
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireMember(req);
    const rl = await rateLimit({ bucket: 'formal_vote_comment', key: user.id, windowMs: 60_000, max: 6 });
    if (!rl.ok) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429 });
    const { id } = await ctx.params;
    const supabase = getServerSupabase();
    const v = await discussionVote(supabase, id);
    if (v.status !== 'published') return NextResponse.json({ error: 'VOTE_NOT_OPEN' }, { status: 409 });
    await assertEligible(supabase, id, user.id);
    const text = String(((await req.json().catch(() => ({}))) as { body?: unknown }).body || '').trim().slice(0, 4000);
    if (!text) return NextResponse.json({ error: 'EMPTY' }, { status: 400 });
    const names = await loadProfileNames(supabase, [user.id]);
    const ins = await supabase.from('formal_vote_comments').insert([{ vote_id: id, user_id: user.id, author_name: names.get(user.id)?.name || null, body: text }]).select('id').single();
    if (ins.error) throw ins.error;
    return NextResponse.json({ ok: true, id: ins.data.id });
  } catch (error) {
    return votingErrorResponse(error);
  }
}
