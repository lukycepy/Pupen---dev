import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uuidSchema } from '@/lib/admin-content-server';
import { MEMBER_DOCUMENTS_BUCKET, MEMBER_DOCUMENT_COLUMNS } from '@/lib/members';
import { getServerSupabase } from '@/lib/supabase-server';
import { memberDocumentSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = memberDocumentSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase.from('member_documents').select(MEMBER_DOCUMENT_COLUMNS).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    const { data, error } = await supabase.from('member_documents').update(parsed.data).eq('id', id).select(MEMBER_DOCUMENT_COLUMNS).single();
    if (error) throw error;
    // Nahrazený soubor z privátního bucketu smažeme, ať tam nezůstávají osiřelé interní dokumenty.
    if (current.file_url !== parsed.data.file_url) await supabase.storage.from(MEMBER_DOCUMENTS_BUCKET).remove([current.file_url as string]);
    const { oldValue, newValue } = diffFields(current, parsed.data);
    await logAdminAction(ctx, { action: 'member_document.updated', targetType: 'member_document', targetId: id, oldValue, newValue });
    return NextResponse.json({ item: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/documents/[id]');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const { data, error } = await supabase.from('member_documents').delete().eq('id', id).select('title_cs, category, file_url').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    const { error: removeError } = await supabase.storage.from(MEMBER_DOCUMENTS_BUCKET).remove([data.file_url as string]);
    if (removeError) console.error('[admin/members/documents] Smazání souboru selhalo:', removeError.message);
    await logAdminAction(ctx, { action: 'member_document.deleted', targetType: 'member_document', targetId: id, oldValue: data });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/documents/[id]');
  }
}
