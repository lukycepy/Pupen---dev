import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { votingErrorResponse } from '@/lib/voting/member-api';
import { getVoteSettings } from '@/lib/voting/votes';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** POST { proxyId } – udělí (nebo změní) plnou moc. Pravidla hlídá SQL funkce formal_vote_set_proxy. */
export async function POST(req: Request, ctx: Ctx) {
  const moduleBlocked = await moduleApiGuard(req, 'hlasovani');
  if (moduleBlocked) return moduleBlocked;

  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireMember(req);
    const { id } = await ctx.params;
    if (!(await getVoteSettings(getServerSupabase())).proxies_enabled) return NextResponse.json({ error: 'PROXY_NOT_ALLOWED' }, { status: 409 });
    const body = (await req.json().catch(() => ({}))) as { proxyId?: unknown };
    const proxyId = String(body.proxyId || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(proxyId)) return NextResponse.json({ error: 'PROXY_TARGET_NOT_ELIGIBLE' }, { status: 400 });
    const res = await getServerSupabase().rpc('formal_vote_set_proxy', { p_vote_id: id, p_grantor_id: user.id, p_proxy_id: proxyId });
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, id: res.data });
  } catch (error) {
    return votingErrorResponse(error);
  }
}

/** DELETE – odvolá plnou moc (jen do lhůty před začátkem). */
export async function DELETE(req: Request, ctx: Ctx) {
  const moduleBlocked = await moduleApiGuard(req, 'hlasovani');
  if (moduleBlocked) return moduleBlocked;

  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireMember(req);
    const { id } = await ctx.params;
    const res = await getServerSupabase().rpc('formal_vote_revoke_proxy', { p_vote_id: id, p_grantor_id: user.id });
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, revoked: !!res.data });
  } catch (error) {
    return votingErrorResponse(error);
  }
}
