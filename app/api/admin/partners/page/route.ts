import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { PAGE_COLUMNS } from '@/lib/partners';
import { getServerSupabase } from '@/lib/supabase-server';
import { pageSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Texty veřejné stránky Partneři / Spolupráce a media kit (WEB-018). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'partners', 'view');
    const { data, error } = await getServerSupabase().from('partner_page').select(PAGE_COLUMNS).eq('id', true).maybeSingle();
    if (error) throw error;
    return NextResponse.json({ page: data ?? { intro_cs: '', intro_en: '', offer_cs: '', offer_en: '', media_kit_url: null, contact_email: null } }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/partners/page');
  }
}

export async function PATCH(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'partners', 'edit');
    const parsed = pageSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { error } = await getServerSupabase().from('partner_page').upsert({ id: true, ...parsed.data, updated_by: ctx.user.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    await logAdminAction(ctx, { action: 'partner.page_updated', targetType: 'partner_page', newValue: { media_kit: !!parsed.data.media_kit_url } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/partners/page');
  }
}
