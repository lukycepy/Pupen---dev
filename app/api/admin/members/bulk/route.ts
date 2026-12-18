import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { MEMBER_LIMITS, MEMBERSHIP_STATUSES } from '@/lib/members';
import { recordPositionChange } from '@/lib/members-admin-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    ids: z.array(uuidSchema).min(1).max(200),
    status: z.enum(MEMBERSHIP_STATUSES).optional(),
    /** Prázdný řetězec = funkci odebrat; vynechané pole = beze změny. */
    member_position: z.string().trim().max(MEMBER_LIMITS.position).optional(),
  })
  .strict()
  .refine((b) => b.status !== undefined || b.member_position !== undefined);

/**
 * Hromadná změna stavu a funkce vybraných členů (MEM-052). Oprávnění members 'edit', jeden záznam v audit logu
 * s počty. Funkce se mění jen u členů ve stavu `member` (jinak ji nelze držet), změna se zapíše do historie funkcí.
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'edit');
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { ids, status, member_position } = parsed.data;
    const supabase = getServerSupabase();
    const { data: rows, error } = await supabase.from('profiles').select('id, role, is_member, membership_status, member_position, member_since').in('id', ids);
    if (error) throw error;
    let changed = 0;
    for (const r of rows ?? []) {
      const nextStatus = status ?? (r.membership_status as string | null) ?? (r.is_member ? 'member' : 'applicant');
      const isMember = nextStatus === 'member';
      const wantedPosition = member_position === undefined ? (r.member_position as string | null) : member_position || null;
      const nextPosition = isMember ? wantedPosition : null;
      const update = {
        is_member: isMember,
        membership_status: nextStatus,
        member_position: nextPosition,
        member_since: isMember ? (r.member_since as string | null) ?? new Date().toISOString().slice(0, 10) : (r.member_since as string | null),
        ...(status && status !== 'paused' ? { paused_until: null } : {}),
        // Alumni nemá práva výboru: správcovská role a oprávnění modulů se odeberou (superadmin se nemění).
        ...(nextStatus === 'alumni' && (r.role === 'admin' || r.role === 'moderator') ? { role: 'member', module_permissions: {} } : {}),
      };
      const { error: updateError } = await supabase.from('profiles').update(update).eq('id', r.id);
      if (updateError) throw updateError;
      await recordPositionChange(r.id as string, r.member_position as string | null, nextPosition, ctx.user.id);
      changed += 1;
    }
    await logAdminAction(ctx, { action: 'member.bulk_updated', targetType: 'profile', details: { requested: ids.length, changed, status: status ?? null, position_set: member_position !== undefined } });
    return NextResponse.json({ changed }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/bulk');
  }
}
