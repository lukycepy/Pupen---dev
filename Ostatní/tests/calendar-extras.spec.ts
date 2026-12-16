import { expect, test } from '@playwright/test';
import { heatmap, semesterOf } from '../../lib/calendar-extras';

test('semestry: leden patří k zimnímu semestru předchozího roku', () => {
  expect(semesterOf('2027-01-15')).toEqual({ year: 2026, semester: 'winter' });
  expect(semesterOf('2026-03-01')).toEqual({ year: 2026, semester: 'summer' });
  expect(semesterOf('2026-08-01')).toEqual({ year: 2026, semester: 'break' });
  expect(heatmap(['2026-10-01', '2027-01-02', '2026-04-01', '2026-10-09']).map((r) => [r.semester, r.total, r.months['10'] ?? 0])).toEqual([['winter', 3, 2], ['summer', 1, 0]]);
});

test('nové endpointy nejsou veřejné', async ({ request }) => {
  for (const url of ['/api/members/calendar', '/api/admin/calendar/heatmap', '/api/admin/events/00000000-0000-0000-0000-000000000000/budget']) expect([401, 404], url).toContain((await request.get(url)).status());
  expect([401, 404]).toContain((await request.post('/api/cron/calendar-notify')).status());
  expect([404, 429]).toContain((await request.post('/api/public/tickets/neplatny/photos', { data: {} })).status());
});
