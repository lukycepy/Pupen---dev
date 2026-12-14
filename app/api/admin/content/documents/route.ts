import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { DOCUMENT_COLUMNS, documentSchema } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Veřejné dokumenty spolku (WEB-012): stanovy, výroční zprávy, etický kodex… */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'documents', 'view');
    const { data, error } = await getServerSupabase().from('public_documents').select(DOCUMENT_COLUMNS).order('category').order('position').order('year', { ascending: false, nullsFirst: false });
    if (error) throw error;
    return NextResponse.json({ items: data ?? [], canEdit: effectiveAccess(ctx.profile, 'documents') === 'edit' }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/documents');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'documents', 'edit');
    const parsed = documentSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().from('public_documents').insert({ ...parsed.data, created_by: ctx.user.id }).select(DOCUMENT_COLUMNS).single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'document.created', targetType: 'document', targetId: data.id, newValue: parsed.data });
    return NextResponse.json({ item: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/documents');
  }
}
