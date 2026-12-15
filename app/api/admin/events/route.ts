import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uniqueSlug } from '@/lib/admin-content-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { EVENT_ADMIN_COLUMNS, eventFieldsErrorCode, eventFieldsSchema, newPrivateToken } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Seznam akcí pro admin (?trash=1 = koš, ADM-019). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'view');
    const trash = new URL(req.url).searchParams.get('trash') === '1';
    let query = getServerSupabase().from('events').select(EVENT_ADMIN_COLUMNS).order('starts_at', { ascending: false }).limit(500);
    query = trash ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null);
    const { data, error } = await query;
    if (error) throw error;
    return NextResponse.json({ items: data ?? [], canEdit: effectiveAccess(ctx.profile, 'events') === 'edit' }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const parsed = eventFieldsSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError(eventFieldsErrorCode(parsed.error), 400);
    const fields = parsed.data;
    const slug = await uniqueSlug('events', fields.slug || fields.title_cs);
    const { data, error } = await getServerSupabase()
      .from('events')
      .insert({ ...fields, slug, private_token: fields.visibility === 'private_link' ? newPrivateToken() : null, created_by: ctx.user.id })
      .select(EVENT_ADMIN_COLUMNS)
      .single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'event.created', targetType: 'event', targetId: data.id, newValue: { slug, title_cs: fields.title_cs, status: fields.status } });
    return NextResponse.json({ item: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events');
  }
}
