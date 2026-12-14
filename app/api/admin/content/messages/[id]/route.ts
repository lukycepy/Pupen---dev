import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { CONTACT_STATUSES } from '@/lib/content';
import { getServerSupabase } from '@/lib/supabase-server';
import { MESSAGE_COLUMNS } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };
const Body = z.object({ status: z.enum(CONTACT_STATUSES) }).strict();

/** Změna stavu zprávy (nová → řeší se → vyřízeno). Audit neukládá osobní údaje, jen stav. */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'contact', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase.from('contact_messages').select('status').eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    const { data, error } = await supabase
      .from('contact_messages')
      .update({ status: parsed.data.status, handled_by: ctx.user.id })
      .eq('id', id)
      .select(MESSAGE_COLUMNS)
      .single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'contact_message.status_changed', targetType: 'contact_message', targetId: id, oldValue: current.status, newValue: parsed.data.status });
    return NextResponse.json({ item: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/messages/[id]');
  }
}

/** Smazání zprávy (např. na žádost odesílatele podle čl. 17 GDPR). */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'contact', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('contact_messages').delete().eq('id', id).select('topic').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'contact_message.deleted', targetType: 'contact_message', targetId: id, oldValue: { topic: data.topic } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/messages/[id]');
  }
}
