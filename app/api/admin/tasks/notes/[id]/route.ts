import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { NOTE_COLUMNS } from '@/lib/tasks';
import { noteSchema } from '../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Uložení poznámky. Když ji mezitím změnil někdo jiný (jiné updated_at), vrací 409 conflict. */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'tasks', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = noteSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { base_updated_at, ...fields } = parsed.data;
    let query = getServerSupabase().from('task_notes').update({ ...fields, updated_by: ctx.user.id }).eq('id', id);
    if (base_updated_at) query = query.eq('updated_at', base_updated_at);
    const { data, error } = await query.select(NOTE_COLUMNS).maybeSingle();
    if (error) throw error;
    if (!data) {
      const { data: exists } = await getServerSupabase().from('task_notes').select('id').eq('id', id).maybeSingle();
      return jsonError(exists ? 'conflict' : 'not_found', exists ? 409 : 404);
    }
    await logAdminAction(ctx, { action: 'task_note.updated', targetType: 'task_note', targetId: id, newValue: { title: fields.title } });
    return NextResponse.json({ item: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/tasks/notes/[id]');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'tasks', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('task_notes').delete().eq('id', id).select('title').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'task_note.deleted', targetType: 'task_note', targetId: id, oldValue: data });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/tasks/notes/[id]');
  }
}
