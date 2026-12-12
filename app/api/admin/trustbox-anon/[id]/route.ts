import { NextResponse } from 'next/server';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { deleteAnonReport, getHandlerThread, handlerPost, markHandlerSeen, requireTrustBoxHandler } from '@/lib/trustbox/anon';
import { logSystemAudit } from '@/lib/audit/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { user } = await requireTrustBoxHandler(req);
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest('INVALID_ID');
    const t = await getHandlerThread(id);
    if (!t) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    await markHandlerSeen(id);
    // Audit jen faktu přístupu – bez obsahu.
    await logSystemAudit({ actorType: 'admin', actorUserId: user.id, actorEmail: user.email || null, action: 'TRUSTBOX_ANON_VIEW', entityType: 'trust_box_anon_report', entityId: id });
    return NextResponse.json({ ok: true, ...t }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { text?, requestInfo?, status? } */
export async function POST(req: Request, ctx: Ctx) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireTrustBoxHandler(req);
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest('INVALID_ID');
    const b = (await req.json().catch(() => ({}))) as { text?: unknown; requestInfo?: unknown; status?: unknown };
    const r = await handlerPost(id, { text: typeof b.text === 'string' ? b.text : '', requestInfo: b.requestInfo === true, status: typeof b.status === 'string' ? b.status : undefined });
    if (!r.ok) return badRequest(r.code);
    await logSystemAudit({
      actorType: 'admin',
      actorUserId: user.id,
      actorEmail: user.email || null,
      action: b.requestInfo === true ? 'TRUSTBOX_ANON_INFO_REQUEST' : b.status ? 'TRUSTBOX_ANON_STATUS' : 'TRUSTBOX_ANON_REPLY',
      entityType: 'trust_box_anon_report',
      entityId: id,
      newValue: typeof b.status === 'string' ? { status: b.status } : undefined,
    });
    return NextResponse.json({ ok: true, ...(await getHandlerThread(id)) });
  } catch (e) {
    return routeError(e);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireTrustBoxHandler(req);
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest('INVALID_ID');
    await deleteAnonReport(id);
    await logSystemAudit({ actorType: 'admin', actorUserId: user.id, actorEmail: user.email || null, action: 'TRUSTBOX_ANON_DELETE', entityType: 'trust_box_anon_report', entityId: id });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
