import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { MEMBER_LIMITS } from '@/lib/members';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const PostBody = z
  .object({ position: z.string().trim().min(1).max(MEMBER_LIMITS.position), start_date: date, end_date: date.nullable() })
  .strict()
  .refine((b) => !b.end_date || b.end_date >= b.start_date);

/** Ruční doplnění historické funkce člena (MEM-038), např. dřívější období před zavedením portálu. */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = PostBody.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase()
      .from('member_position_history')
      .insert({ profile_id: id, ...parsed.data, created_by: ctx.user.id })
      .select('id, position, start_date, end_date')
      .single();
    if (error) {
      if (error.code === '23503') return jsonError('not_found', 404);
      throw error;
    }
    await logAdminAction(ctx, { action: 'member.history_added', targetType: 'profile', targetId: id, newValue: parsed.data });
    return NextResponse.json({ item: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/[id]/history');
  }
}

/** Smazání záznamu historie (?itemId=uuid). */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'edit');
    const { id } = await params;
    const itemId = new URL(req.url).searchParams.get('itemId') || '';
    if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(itemId).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('member_position_history').delete().eq('id', itemId).eq('profile_id', id).select('position').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'member.history_deleted', targetType: 'profile', targetId: id, oldValue: { position: data.position } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/[id]/history');
  }
}
