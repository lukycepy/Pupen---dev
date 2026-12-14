import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { CHECKLIST_PHASES } from '@/lib/content';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const ItemFields = z.object({
  phase: z.enum(CHECKLIST_PHASES),
  title: z.string().trim().min(1).max(200),
  assignee: z.string().trim().max(120).default(''),
  is_done: z.boolean().default(false),
  position: z.number().int().min(0).max(10000).default(0),
});
const PatchBody = ItemFields.partial().extend({ item_id: uuidSchema }).strict();
const DeleteBody = z.object({ item_id: uuidSchema }).strict();

async function eventExists(id: string) {
  const { data, error } = await getServerSupabase().from('events').select('id').eq('id', id).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** Interní checklist přípravy akce (EVT-025): přidání položky. */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success || !(await eventExists(id))) return jsonError('not_found', 404);
    const parsed = ItemFields.strict().safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().from('event_checklist_items').insert({ ...parsed.data, event_id: id }).select('*').single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'event.checklist_added', targetType: 'event', targetId: id, newValue: parsed.data });
    return NextResponse.json({ item: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/checklist');
  }
}

export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = PatchBody.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { item_id, ...fields } = parsed.data;
    const { data, error } = await getServerSupabase().from('event_checklist_items').update(fields).eq('id', item_id).eq('event_id', id).select('*').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'event.checklist_updated', targetType: 'event', targetId: id, newValue: { item_id, ...fields } });
    return NextResponse.json({ item: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/checklist');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = DeleteBody.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().from('event_checklist_items').delete().eq('id', parsed.data.item_id).eq('event_id', id).select('title').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'event.checklist_removed', targetType: 'event', targetId: id, oldValue: { item_id: parsed.data.item_id, title: data.title } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/checklist');
  }
}
