import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { mapVoteError } from '@/lib/voting/votes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

function errorResponse(error: unknown) {
  const mapped = mapVoteError(error);
  if (mapped) return NextResponse.json({ error: mapped.code }, { status: mapped.status });
  const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message || 'Error');
  return NextResponse.json({ error: message }, { status: message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500 });
}

/** POST { grantorId, proxyId } – admin eviduje plnou moc (jen se zapnutým přepínačem plných mocí). */
export async function POST(req: Request, ctx: Ctx) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await ctx.params;
    const body = (await req.json().catch(() => ({}))) as { grantorId?: unknown; proxyId?: unknown };
    const grantorId = String(body.grantorId || '');
    const proxyId = String(body.proxyId || '');
    if (!UUID.test(grantorId) || !UUID.test(proxyId)) return NextResponse.json({ error: 'PROXY_TARGET_NOT_ELIGIBLE' }, { status: 400 });
    const res = await getServerSupabase().rpc('formal_vote_admin_set_proxy', { p_vote_id: id, p_grantor_id: grantorId, p_proxy_id: proxyId, p_actor_id: user.id, p_actor_email: user.email || null });
    if (res.error) throw res.error;
    await writeAdminAudit({ adminEmail: user.email, action: 'FORMAL_VOTE_PROXY_SET', targetId: id, details: { grantorId, proxyId } });
    return NextResponse.json({ ok: true, id: res.data });
  } catch (error) {
    return errorResponse(error);
  }
}

/** DELETE ?grantorId= – odvolání plné moci (jen dokud zmocněnec nehlasoval). */
export async function DELETE(req: Request, ctx: Ctx) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await ctx.params;
    const grantorId = String(new URL(req.url).searchParams.get('grantorId') || '');
    if (!UUID.test(grantorId)) return NextResponse.json({ error: 'BAD_INPUT' }, { status: 400 });
    const res = await getServerSupabase().rpc('formal_vote_admin_revoke_proxy', { p_vote_id: id, p_grantor_id: grantorId, p_actor_id: user.id, p_actor_email: user.email || null });
    if (res.error) throw res.error;
    await writeAdminAudit({ adminEmail: user.email, action: 'FORMAL_VOTE_PROXY_REVOKE', targetId: id, details: { grantorId } });
    return NextResponse.json({ ok: true, revoked: !!res.data });
  } catch (error) {
    return errorResponse(error);
  }
}
