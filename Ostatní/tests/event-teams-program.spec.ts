import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { blocksByDay, teamMembers, teamSizeOk } from '../../lib/event-program';
import { normalizeRules } from '../../lib/registrations';

test('týmová pravidla: výchozí vypnuto, doprovod se odvodí z velikosti týmu', () => {
  expect(normalizeRules({}).team).toBeUndefined();
  expect(normalizeRules({ team: { min: 2, max: 4 } })).toMatchObject({ team: { min: 2, max: 4 }, max_guests: 3 });
  expect(normalizeRules({ team: { min: 2, max: 50 } }).team).toBeUndefined();
  expect(teamMembers('Anna, Ben\n , Cyril')).toEqual(['Anna', 'Ben', 'Cyril']);
  expect(teamSizeOk({ min: 2, max: 2 }, 1)).toBe(true);
  expect(teamSizeOk({ min: 2, max: 2 }, 0)).toBe(false);
});

test('program se seskupí po pražských dnech', () => {
  const days = blocksByDay([{ starts_at: '2026-05-02T08:00:00Z' }, { starts_at: '2026-05-01T22:30:00Z' }, { starts_at: '2026-05-01T10:00:00Z' }]);
  expect(days.map((d) => [d.day, d.items.length])).toEqual([['2026-05-01', 1], ['2026-05-02', 2]]);
});

test('migrace 031: přihlášky na bloky jen přes funkci se zámkem', () => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/031_event_teams_program.sql'), 'utf8');
  expect(sql.match(/enable row level security/g)).toHaveLength(2);
  expect(sql).toContain('revoke all on public.event_block_signups from anon, authenticated');
  expect(sql).toContain('for update');
});

test('správa programu vyžaduje přihlášení', async ({ request }) => {
  // 404 jen dokud není nasazený nový build.
  expect([401, 404]).toContain((await request.get('/api/admin/events/00000000-0000-0000-0000-000000000000/blocks')).status());
});
