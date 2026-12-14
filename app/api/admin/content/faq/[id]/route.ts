import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { FAQ_COLUMNS, faqSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'faq', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = faqSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase.from('faq_items').select(FAQ_COLUMNS).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    const { data, error } = await supabase.from('faq_items').update(parsed.data).eq('id', id).select(FAQ_COLUMNS).single();
    if (error) throw error;
    const { oldValue, newValue } = diffFields(current, parsed.data);
    await logAdminAction(ctx, { action: 'faq.updated', targetType: 'faq', targetId: id, oldValue, newValue });
    return NextResponse.json({ item: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/faq/[id]');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'faq', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('faq_items').delete().eq('id', id).select('question_cs').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'faq.deleted', targetType: 'faq', targetId: id, oldValue: data });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/faq/[id]');
  }
}
