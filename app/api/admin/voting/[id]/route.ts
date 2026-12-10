import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { autoCloseExpired, mapVoteError } from '@/lib/voting/votes';
import { parseVoteInput } from '@/lib/voting/input';
import { loadVoteDetail } from '@/lib/voting/export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

function errorResponse(error: unknown) {
  const mapped = mapVoteError(error);
  if (mapped) return NextResponse.json({ error: mapped.code }, { status: mapped.status });
  const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message || 'Error');
  const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
  return NextResponse.json({ error: message }, { status });
}

/** GET – detail: průběžný výsledek (kvórum), jmenovité hlasy, plné moci, audit. */
export async function GET(req: Request, ctx: Ctx) {
  try {
    await requireModulePermission(req, 'voting', 'view');
    const { id } = await ctx.params;
    const supabase = getServerSupabase();
    await autoCloseExpired(supabase);
    const detail = await loadVoteDetail(supabase, id);
    if (!detail) return NextResponse.json({ error: 'VOTE_NOT_FOUND' }, { status: 404 });
    const audit = await supabase.from('formal_vote_audit').select('id, created_at, actor_id, actor_email, action, details').eq('vote_id', id).order('id', { ascending: true }).limit(1000);
    return NextResponse.json({ ok: true, ...detail, audit: audit.data || [] });
  } catch (error) {
    return errorResponse(error);
  }
}

/** PATCH – úprava konceptu, nebo { action: 'publish' | 'close' | 'cancel' }. */
export async function PATCH(req: Request, ctx: Ctx) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await ctx.params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const supabase = getServerSupabase();
    const action = String(body.action || '');

    if (action === 'publish') {
      const res = await supabase.rpc('formal_vote_publish', { p_vote_id: id, p_actor_id: user.id, p_actor_email: user.email || null });
      if (res.error) throw res.error;
      await writeAdminAudit({ adminEmail: user.email, action: 'FORMAL_VOTE_PUBLISH', targetId: id, details: { eligible: res.data } });
      return NextResponse.json({ ok: true, eligible: res.data });
    }
    if (action === 'close' || action === 'cancel') {
      const res = await supabase.rpc('formal_vote_close', { p_vote_id: id, p_actor_id: user.id, p_actor_email: user.email || null, p_cancel: action === 'cancel' });
      if (res.error) throw res.error;
      await writeAdminAudit({ adminEmail: user.email, action: action === 'cancel' ? 'FORMAL_VOTE_CANCEL' : 'FORMAL_VOTE_CLOSE', targetId: id, details: res.data });
      return NextResponse.json({ ok: true, result: res.data });
    }

    const cur = await supabase.from('formal_votes').select('status').eq('id', id).maybeSingle();
    if (!cur.data) return NextResponse.json({ error: 'VOTE_NOT_FOUND' }, { status: 404 });
    if (cur.data.status !== 'draft') return NextResponse.json({ error: 'VOTE_NOT_DRAFT' }, { status: 409 });
    const parsed = parseVoteInput(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const upd = await supabase.from('formal_votes').update({ ...parsed.row, updated_at: new Date().toISOString() }).eq('id', id).eq('status', 'draft').select('*').single();
    if (upd.error) throw upd.error;
    await supabase.from('formal_vote_audit').insert([{ vote_id: id, actor_id: user.id, actor_email: user.email, action: 'vote_updated', details: parsed.row }]);
    return NextResponse.json({ ok: true, vote: upd.data });
  } catch (error) {
    return errorResponse(error);
  }
}

/** DELETE – jen koncept (vyhlášené hlasování lze pouze zrušit, záznam zůstává). */
export async function DELETE(req: Request, ctx: Ctx) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await ctx.params;
    const supabase = getServerSupabase();
    const del = await supabase.from('formal_votes').delete().eq('id', id).eq('status', 'draft').select('id, title');
    if (del.error) throw del.error;
    if (!del.data?.length) return NextResponse.json({ error: 'VOTE_NOT_DRAFT' }, { status: 409 });
    await writeAdminAudit({ adminEmail: user.email, action: 'FORMAL_VOTE_DELETE', targetId: id, details: del.data[0] });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
