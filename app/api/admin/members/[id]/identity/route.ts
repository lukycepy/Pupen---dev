import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { MEMBER_PHONE_RE } from '@/lib/members';
import { isRealName } from '@/lib/real-name';
import { roleRank } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    full_name: z.string().trim().max(120).refine(isRealName),
    phone: z.string().trim().max(30).refine((v) => v === '' || MEMBER_PHONE_RE.test(v)).optional(),
  })
  .strict();

/**
 * Úprava skutečného jména a telefonu člena (jen admin / superadmin s oprávněním members/edit). Jméno musí být skutečné
 * (jméno a příjmení, žádná pomlčka); stejné jméno pak používají plné moci, PDF a přehledy. Do auditu jde starý a nový údaj.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'edit');
    if (roleRank(ctx.profile.role) < roleRank('admin')) return jsonError('forbidden', 403);
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const db = getServerSupabase();
    const { data: before, error: loadError } = await db.from('profiles').select('full_name, phone, role').eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!before) return jsonError('not_found', 404);
    // Superadmina upravuje jen superadmin.
    if (before.role === 'superadmin' && ctx.profile.role !== 'superadmin') return jsonError('superadmin_only', 403);
    const { error } = await db.from('profiles').update(parsed.data.phone === undefined ? { full_name: parsed.data.full_name } : { full_name: parsed.data.full_name, phone: parsed.data.phone || null }).eq('id', id);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'member.identity_changed', targetType: 'profile', targetId: id, oldValue: { full_name: before.full_name, phone: before.phone }, newValue: { full_name: parsed.data.full_name, phone: parsed.data.phone === undefined ? before.phone : parsed.data.phone || null } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/[id]/identity');
  }
}
