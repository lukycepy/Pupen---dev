import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { MEMBER_LIMITS, MEMBERSHIP_STATUSES, effectiveStatus, type AdminMembership } from '@/lib/members';
import { recordPositionChange } from '@/lib/members-admin-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    /** MEM-005: stav členství; `is_member` (hlasovací právo) se z něj odvodí. Starší klienti smí poslat jen `is_member`. */
    status: z.enum(MEMBERSHIP_STATUSES).optional(),
    paused_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    is_member: z.boolean().optional(),
    member_since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    member_position: z
      .string()
      .trim()
      .max(MEMBER_LIMITS.position)
      .transform((v) => (v ? v : null))
      .nullable(),
  })
  .strict();

const COLUMNS = 'is_member, member_since, member_position, membership_status, paused_until';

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
    const status = body.status ?? (body.is_member === undefined ? null : body.is_member ? 'member' : 'applicant');
    if (!status) return jsonError('invalid_input', 400);
    const isMember = status === 'member';
    const update = {
      is_member: isMember,
      membership_status: status,
      member_since: isMember ? body.member_since ?? new Date().toISOString().slice(0, 10) : body.member_since,
      member_position: isMember ? body.member_position : null,
      paused_until: status === 'paused' ? body.paused_until ?? null : null,
    };

    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase.from('profiles').select(`${COLUMNS}, email`).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    const { data, error } = await supabase.from('profiles').update(update).eq('id', id).select(COLUMNS).single();
    if (error) throw error;

    await recordPositionChange(id, current.member_position as string | null, update.member_position, ctx.user.id);
    const before = { is_member: current.is_member, member_since: current.member_since, member_position: current.member_position, status: effectiveStatus(current) };
    await logAdminAction(ctx, {
      action: current.is_member === update.is_member && effectiveStatus(current) === status ? 'member.updated' : update.is_member ? 'member.granted' : 'member.revoked',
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
