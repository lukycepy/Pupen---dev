import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** MEM-029: účast na schůzích se odvozuje z hlasování a neprozrazuje, jak kdo hlasoval. */
test.describe('Účast na schůzích', () => {
  test('server čte jen voting_participation, nikdy voting_ballots', () => {
    const src = readFileSync('lib/voting-server.ts', 'utf8');
    const part = src.slice(src.indexOf('export async function loadSessionAttendance'));
    expect(part).toContain('voting_participation');
    expect(part).not.toContain('voting_ballots');
  });
  test('API účasti: bez přihlášení 401 (404 před nasazením)', async ({ request }) => {
    const res = await request.get('/api/admin/voting/sessions/00000000-0000-4000-8000-000000000000/attendance');
    expect([401, 404]).toContain(res.status());
  });
});
