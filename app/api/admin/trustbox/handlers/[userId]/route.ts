import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ userId: string }> };

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'trustbox', 'edit');
    if (ctx.profile.role !== 'superadmin') return jsonError('superadmin_only', 403);
    const { userId } = await params;
    if (!uuidSchema.safeParse(userId).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('trustbox_handlers').delete().eq('user_id', userId).select('user_id').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'trustbox.handler_removed', targetType: 'user', targetId: userId });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/trustbox/handlers/[userId]');
  }
}
