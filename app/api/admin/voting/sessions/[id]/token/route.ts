import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Přegenerování odkazu na 16:9 projekci: starý odkaz okamžitě přestane fungovat. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const token = randomBytes(32).toString('base64url');
    const { data, error } = await getServerSupabase().from('voting_sessions').update({ projection_token: token }).eq('id', id).select('id').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'voting_session.projection_regenerated', targetType: 'voting_session', targetId: id });
    return NextResponse.json({ token }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]/token');
  }
}
