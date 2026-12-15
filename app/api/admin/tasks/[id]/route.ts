import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { TASK_COLUMNS } from '@/lib/tasks';
import { loadTasks, setAssignees } from '@/lib/tasks-server';
import { moveSchema, taskSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Úprava úkolu (celý formulář), nebo jen přesun na Kanbanu ({ status, position }). */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'tasks', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const body = await readJson(req);
    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase.from('tasks').select(TASK_COLUMNS).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    const completedAt = (status: string) => (status === 'done' ? (current.status === 'done' ? current.completed_at : new Date().toISOString()) : null);

    const move = moveSchema.safeParse(body);
    if (move.success) {
      const { error } = await supabase.from('tasks').update({ ...move.data, completed_at: completedAt(move.data.status) }).eq('id', id);
      if (error) throw error;
      if (move.data.status !== current.status) {
        await logAdminAction(ctx, { action: 'task.moved', targetType: 'task', targetId: id, oldValue: { status: current.status }, newValue: { status: move.data.status } });
      }
    } else {
      const parsed = taskSchema.safeParse(body);
      if (!parsed.success) return jsonError('invalid_input', 400);
      const { assignees, ...fields } = parsed.data;
      const { error } = await supabase.from('tasks').update({ ...fields, completed_at: completedAt(fields.status) }).eq('id', id);
      if (error) {
        if ((error as { code?: string }).code === '23503') return jsonError('invalid_input', 400);
        throw error;
      }
      await setAssignees(id, assignees);
      const { oldValue, newValue } = diffFields(current as Record<string, unknown>, fields);
      await logAdminAction(ctx, { action: 'task.updated', targetType: 'task', targetId: id, oldValue, newValue: { ...newValue, assignees: assignees.length } });
    }
    const [item] = await loadTasks({ id });
    return NextResponse.json({ item }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/tasks/[id]');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'tasks', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('tasks').delete().eq('id', id).select('title, status').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'task.deleted', targetType: 'task', targetId: id, oldValue: data });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/tasks/[id]');
  }
}
