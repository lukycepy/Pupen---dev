import { TEAM_KEYS, type TeamKey } from '@/lib/teams';

/** Modul Úkoly & Kanban: sdílené konstanty a typy. */
export const TASKS_MODULE = 'tasks' as const;
export const TASK_STATUSES = ['todo', 'doing', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export const TASK_TEAMS = TEAM_KEYS;

export type Task = {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  team: TeamKey | null;
  position: number;
  event_id: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  assignees: string[];
};

export type TaskNote = { id: string; title: string; body: string; is_pinned: boolean; updated_at: string; created_at: string };
export type Assignee = { id: string; name: string };

export const TASK_COLUMNS = 'id, title, description, status, priority, due_date, team, position, event_id, completed_at, created_at, updated_at';
export const NOTE_COLUMNS = 'id, title, body, is_pinned, updated_at, created_at';

/** Pozice při vložení mezi dvě karty (nebo na konec / začátek). */
export function positionBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return 1000;
  if (before === null) return (after as number) - 1000;
  if (after === null) return before + 1000;
  return (before + after) / 2;
}

const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export function sortColumn(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => a.position - b.position || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
}

export function isOverdue(task: Pick<Task, 'due_date' | 'status'>, today: string): boolean {
  return task.status !== 'done' && !!task.due_date && task.due_date < today;
}
