import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { FAQ_COLUMNS, faqSchema } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Často kladené dotazy (WEB-019). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'faq', 'view');
    const { data, error } = await getServerSupabase().from('faq_items').select(FAQ_COLUMNS).order('category').order('position');
    if (error) throw error;
    return NextResponse.json({ items: data ?? [], canEdit: effectiveAccess(ctx.profile, 'faq') === 'edit' }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/faq');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'faq', 'edit');
    const parsed = faqSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().from('faq_items').insert(parsed.data).select(FAQ_COLUMNS).single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'faq.created', targetType: 'faq', targetId: data.id, newValue: { question_cs: parsed.data.question_cs } });
    return NextResponse.json({ item: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/content/faq');
  }
}
