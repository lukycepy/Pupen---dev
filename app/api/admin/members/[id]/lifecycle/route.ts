import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { cancelDeletion, scheduleDeletion, setArchived } from '@/lib/member-lifecycle-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ action: z.enum(['schedule_deletion', 'cancel_deletion', 'archive', 'unarchive']) }).strict();

/** Naplánování smazání (30 dní), zrušení, archivace a obnovení účtu. Jen superadmin; sebe ani jiného superadmina nelze. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'users', 'edit');
    if (ctx.profile.role !== 'superadmin') return jsonError('superadmin_only', 403);
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    if (id === ctx.user.id) return jsonError('cannot_target_self', 409);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    let done: boolean;
    switch (parsed.data.action) {
      case 'schedule_deletion':
        done = !!(await scheduleDeletion(id, { by: ctx, reason: 'manual' }));
        break;
      case 'cancel_deletion':
        done = await cancelDeletion(id, ctx);
        break;
      case 'archive':
        done = await setArchived(id, true, ctx);
        break;
      default:
        done = await setArchived(id, false, ctx);
    }
    if (!done) return jsonError('not_found', 404);
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/[id]/lifecycle');
  }
}
