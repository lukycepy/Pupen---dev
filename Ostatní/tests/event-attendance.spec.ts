import { test, expect } from '@playwright/test';
import { findNoShows, summarizeAttendance } from '../../lib/attendance';

const ev = (id: string) => ({ id, title_cs: `Akce ${id}`, title_en: id, starts_at: `2026-0${id}-01T18:00:00Z` });
const reg = (event_id: string, email: string, checked: boolean, status = 'confirmed') => ({ event_id, email, full_name: null, status, checked_in_at: checked ? '2026-01-01T19:00:00Z' : null });

test.describe('Docházka a no-show (EVT-032, EVT-033)', () => {
  const events = [ev('1'), ev('2'), ev('3')];
  const rows = [
    reg('1', 'A@x.cz', false), reg('2', 'a@x.cz', false), reg('3', 'a@x.cz', false),
    reg('1', 'b@x.cz', true), reg('2', 'b@x.cz', false),
    reg('3', 'c@x.cz', false, 'cancelled'), reg('3', 'd@x.cz', false, 'waitlist'),
  ];
  test('souhrn po akcích', () => {
    const s = summarizeAttendance(events, rows);
    expect(s.find((x) => x.event.id === '1')).toMatchObject({ registered: 2, attended: 1, rate: 50 });
    expect(s.find((x) => x.event.id === '3')?.registered).toBe(1);
  });
  test('no-show: e-mail bez ohledu na velikost, zrušené a náhradníci se nepočítají', () => {
    const n = findNoShows(events, rows, 3);
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ email: 'a@x.cz', noShows: 3 });
    expect(findNoShows(events, rows, 1).map((p) => p.email)).toEqual(['a@x.cz', 'b@x.cz']);
  });
  test('API bez přihlášení → 401', async ({ request }) => {
    expect((await request.get('/api/admin/events/attendance')).status()).toBe(401);
  });
});
