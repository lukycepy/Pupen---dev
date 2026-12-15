import { getServerSupabase } from '@/lib/supabase-server';
import { TASK_COLUMNS, type Task } from '@/lib/tasks';

/** Úkoly s přiřazenými osobami (service role, volat až po requireModulePermission('tasks')). */
export async function loadTasks(filter: { id?: string; includeDoneDays?: number } = {}): Promise<Task[]> {
  const supabase = getServerSupabase();
  let query = supabase.from('tasks').select(TASK_COLUMNS).order('position').limit(2000);
  if (filter.id) query = query.eq('id', filter.id);
  else if (filter.includeDoneDays !== undefined) {
    const since = new Date(Date.now() - filter.includeDoneDays * 86_400_000).toISOString();
    query = query.or(`status.neq.done,completed_at.gte."${since}"`);
  }
  const { data, error } = await query;
  if (error) throw error;
  const ids = (data ?? []).map((t) => t.id as string);
  const byTask = new Map<string, string[]>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data: rows, error: aError } = await supabase.from('task_assignees').select('task_id, user_id').in('task_id', ids.slice(i, i + 300));
    if (aError) throw aError;
    for (const r of rows ?? []) byTask.set(r.task_id as string, [...(byTask.get(r.task_id as string) ?? []), r.user_id as string]);
  }
  return (data ?? []).map((t) => ({ ...(t as Omit<Task, 'assignees'>), assignees: byTask.get(t.id as string) ?? [] }));
}

/** Nastaví zodpovědné osoby úkolu (jen aktivní účty s rolí moderator / admin / superadmin). */
export async function setAssignees(taskId: string, userIds: string[]): Promise<void> {
  const supabase = getServerSupabase();
  const unique = [...new Set(userIds)];
  let valid: string[] = [];
  if (unique.length) {
    const { data, error } = await supabase.from('profiles').select('id').in('id', unique).eq('is_active', true).in('role', ['moderator', 'admin', 'superadmin']);
    if (error) throw error;
    valid = (data ?? []).map((p) => p.id as string);
  }
  const { error: delError } = await supabase.from('task_assignees').delete().eq('task_id', taskId);
  if (delError) throw delError;
  if (valid.length) {
    const { error } = await supabase.from('task_assignees').insert(valid.map((user_id) => ({ task_id: taskId, user_id })));
    if (error) throw error;
  }
}
