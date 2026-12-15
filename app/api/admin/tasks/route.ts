import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { loadTasks, setAssignees } from '@/lib/tasks-server';
import { taskSchema } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Kanban (ADM-012): otevřené úkoly a hotové za posledních ?hotove=dní (výchozí 30). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'tasks', 'view');
    const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get('hotove') ?? 30) || 30, 1), 3650);
    const items = await loadTasks({ includeDoneDays: days });
    return NextResponse.json({ items, canEdit: effectiveAccess(ctx.profile, 'tasks') === 'edit', viewerId: ctx.user.id }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/tasks');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'tasks', 'edit');
    const parsed = taskSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { assignees, ...fields } = parsed.data;
    const supabase = getServerSupabase();
    const { data: last } = await supabase.from('tasks').select('position').eq('status', fields.status).order('position', { ascending: false }).limit(1).maybeSingle();
    const { data, error } = await supabase
      .from('tasks')
      .insert({ ...fields, position: (typeof last?.position === 'number' ? last.position : 0) + 1000, completed_at: fields.status === 'done' ? new Date().toISOString() : null, created_by: ctx.user.id })
      .select('id')
      .single();
    if (error) {
      if ((error as { code?: string }).code === '23503') return jsonError('invalid_input', 400);
      throw error;
    }
    await setAssignees(data.id as string, assignees);
    await logAdminAction(ctx, { action: 'task.created', targetType: 'task', targetId: data.id as string, newValue: { title: fields.title, status: fields.status, assignees: assignees.length } });
    const [item] = await loadTasks({ id: data.id as string });
    return NextResponse.json({ item }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/tasks');
  }
}
