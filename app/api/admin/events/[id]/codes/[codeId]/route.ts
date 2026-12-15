import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; codeId: string }> };

const PatchBody = z.object({ is_active: z.boolean() }).strict();

/** Zapnutí / vypnutí kódu (EVT-019). Už použité registrace zůstávají beze změny. */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id, codeId } = await params;
    if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(codeId).success) return jsonError('not_found', 404);
    const parsed = PatchBody.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().from('event_codes').update({ is_active: parsed.data.is_active }).eq('id', codeId).eq('event_id', id).select('id, code, is_active').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'event_code.updated', targetType: 'event', targetId: id, newValue: { code: data.code, is_active: data.is_active } });
    return NextResponse.json({ item: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/codes/[codeId]');
  }
}

/** Smazání kódu; registrace, které ho použily, se zachovají (code_id → null, sleva v registraci zůstává). */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id, codeId } = await params;
    if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(codeId).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('event_codes').delete().eq('id', codeId).eq('event_id', id).select('code').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'event_code.deleted', targetType: 'event', targetId: id, oldValue: { code: data.code } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/codes/[codeId]');
  }
}
