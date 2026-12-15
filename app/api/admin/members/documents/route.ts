import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { MEMBER_DOCUMENT_COLUMNS } from '@/lib/members';
import { listMemberDocuments } from '@/lib/members-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { memberDocumentSchema } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Interní dokumenty pro členy: zápisy ze schůzí, stanovy a směrnice, rozpočet. */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'view');
    const items = await listMemberDocuments();
    return NextResponse.json({ items, canEdit: effectiveAccess(ctx.profile, 'members') === 'edit' }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/documents');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'members', 'edit');
    const parsed = memberDocumentSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().from('member_documents').insert({ ...parsed.data, created_by: ctx.user.id }).select(MEMBER_DOCUMENT_COLUMNS).single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'member_document.created', targetType: 'member_document', targetId: data.id, newValue: parsed.data });
    return NextResponse.json({ item: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/members/documents');
  }
}
