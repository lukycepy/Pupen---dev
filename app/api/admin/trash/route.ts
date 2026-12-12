import { NextResponse } from 'next/server';
import { hasModulePermission, requireAdmin, requireModulePermission } from '@/lib/server-auth';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { isTrashEntity, listTrash, moveToTrash, purgeFromTrash, restoreFromTrash, TRASH_RETENTION_DAYS, type TrashEntity } from '@/lib/trash';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Oprávnění k přesunu do koše podle typu entity. */
function canTrash(profile: Record<string, unknown>, entity: TrashEntity) {
  if (entity === 'events') return hasModulePermission(profile, 'events', 'edit');
  if (entity === 'posts') return hasModulePermission(profile, 'news', 'edit');
  return profile.can_manage_admins === true;
}

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'trash', 'view');
    return NextResponse.json({ ok: true, retentionDays: TRASH_RETENTION_DAYS, items: await listTrash() });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: 'trash' | 'restore' | 'purge', entity, ids } – purge jen superadmin. */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user, profile } = await requireAdmin(req);
    const b = (await req.json().catch(() => ({}))) as { action?: unknown; entity?: unknown; ids?: unknown };
    if (!isTrashEntity(b.entity)) return badRequest('INVALID_ENTITY');
    const ids = Array.isArray(b.ids) ? Array.from(new Set(b.ids.filter(isUuid))).slice(0, 200) : [];
    if (!ids.length) return badRequest('INVALID_ID');
    const p = profile as unknown as Record<string, unknown>;
    const by = user.email || null;

    if (b.action === 'trash') {
      if (!canTrash(p, b.entity)) throw new Error('Forbidden');
      const safeIds = b.entity === 'profiles' ? ids.filter((id) => id !== user.id) : ids;
      return NextResponse.json({ ok: true, count: await moveToTrash(b.entity, safeIds, by) });
    }
    if (b.action === 'restore') {
      if (!hasModulePermission(p, 'trash', 'edit') && !canTrash(p, b.entity)) throw new Error('Forbidden');
      return NextResponse.json({ ok: true, count: await restoreFromTrash(b.entity, ids, by) });
    }
    if (b.action === 'purge') {
      if (p.can_manage_admins !== true) throw new Error('Forbidden');
      const r = await purgeFromTrash(b.entity, ids, { type: 'admin', email: by });
      return NextResponse.json({ ok: true, count: r.purged, failed: r.failed.length });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
