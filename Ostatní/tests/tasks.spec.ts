import { test, expect } from '@playwright/test';
import { isOverdue, positionBetween, sortColumn, type Task } from '../../lib/tasks';

/** Modul Úkoly & Kanban (migrace 015): interní, bez veřejné stránky. Admin API a cron bez tokenu → 401. */

const UUID = '00000000-0000-0000-0000-000000000000';

test.describe('Admin API úkolů bez tokenu → 401', () => {
  const endpoints: Array<{ method: 'get' | 'post' | 'patch' | 'delete'; path: string }> = [
    { method: 'get', path: '/api/admin/tasks' },
    { method: 'post', path: '/api/admin/tasks' },
    { method: 'patch', path: `/api/admin/tasks/${UUID}` },
    { method: 'delete', path: `/api/admin/tasks/${UUID}` },
    { method: 'get', path: '/api/admin/tasks/assignees' },
    { method: 'get', path: '/api/admin/tasks/notes' },
    { method: 'post', path: '/api/admin/tasks/notes' },
    { method: 'patch', path: `/api/admin/tasks/notes/${UUID}` },
    { method: 'delete', path: `/api/admin/tasks/notes/${UUID}` },
    { method: 'post', path: '/api/cron/tasks' },
  ];
  for (const { method, path } of endpoints) {
    test(`${method.toUpperCase()} ${path}`, async ({ request }) => {
      const res = await request[method](path, method === 'get' || method === 'delete' ? {} : { data: {} });
      expect(res.status()).toBe(401);
    });
  }
});

test.describe('Kanban: pořadí a termíny', () => {
  const task = (id: string, position: number, priority: Task['priority'] = 'normal'): Task => ({
    id, title: id, description: '', status: 'todo', priority, due_date: null, team: null, position, event_id: null, completed_at: null, created_at: '', updated_at: '', assignees: [],
  });

  test('pozice mezi kartami', () => {
    expect(positionBetween(null, null)).toBe(1000);
    expect(positionBetween(1000, null)).toBe(2000);
    expect(positionBetween(null, 1000)).toBe(0);
    expect(positionBetween(1000, 2000)).toBe(1500);
  });

  test('řazení podle pozice, pak priority', () => {
    expect(sortColumn([task('b', 2), task('a', 1), task('u', 2, 'urgent')]).map((t) => t.id)).toEqual(['a', 'u', 'b']);
  });

  test('po termínu jen u nedokončených', () => {
    expect(isOverdue({ status: 'todo', due_date: '2026-12-01' }, '2026-12-15')).toBe(true);
    expect(isOverdue({ status: 'done', due_date: '2026-12-01' }, '2026-12-15')).toBe(false);
    expect(isOverdue({ status: 'doing', due_date: '2026-12-15' }, '2026-12-15')).toBe(false);
    expect(isOverdue({ status: 'doing', due_date: null }, '2026-12-15')).toBe(false);
  });
});
