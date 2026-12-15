import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { MEMBER_LIMITS, type AdminMembership } from '@/lib/members';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    is_member: z.boolean(),
    member_since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    member_position: z
      .string()
      .trim()
      .max(MEMBER_LIMITS.position)
      .transform((v) => (v ? v : null))
      .nullable(),
  })
  .strict();

const COLUMNS = 'is_member, member_since, member_position';

/**
 * Označení / odebrání statusu aktivního člena s hlasovacím právem (MEM-002/005). Oprávnění modulu members 'edit'.
 * Odebráním členství zaniká i token členské kartičky (trigger v migraci 007). Každá změna jde do audit logu.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const update = {
      is_member: body.is_member,
      member_since: body.is_member ? body.member_since ?? new Date().toISOString().slice(0, 10) : body.member_since,
      member_position: body.is_member ? body.member_position : null,
    };

    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase.from('profiles').select(`${COLUMNS}, email`).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    const { data, error } = await supabase.from('profiles').update(update).eq('id', id).select(COLUMNS).single();
    if (error) throw error;

    const before = { is_member: current.is_member, member_since: current.member_since, member_position: current.member_position };
    await logAdminAction(ctx, {
      action: current.is_member === update.is_member ? 'member.updated' : update.is_member ? 'member.granted' : 'member.revoked',
      targetType: 'profile',
      targetId: id,
      oldValue: before,
      newValue: data,
      details: { email: current.email },
    });
    return NextResponse.json({ membership: data as AdminMembership }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/[id]');
  }
}
