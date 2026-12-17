import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { badges, feeReminder, level, parseMemberCsv, points, semesterStart } from '../../lib/community';
import { expectNotPublic } from './not-public';

test('body, úrovně, odznaky a pololetí', () => {
  const s = { hours: 6, events: 2, kudos: 5 };
  expect(points(s)).toBe(80);
  expect([level(0), level(80), level(999)]).toEqual([1, 2, 4]);
  expect(badges(s)).toEqual(['first_event', 'helper', 'appreciated']);
  expect([semesterStart('2026-12-16'), semesterStart('2027-01-10'), semesterStart('2027-03-01')]).toEqual(['2026-09-01', '2026-09-01', '2027-02-01']);
});

test('upomínky příspěvků 14 dní, 3 dny a po splatnosti, každá jednou', () => {
  expect(feeReminder('2026-12-30', '2026-12-16', [])).toBe('14');
  expect(feeReminder('2026-12-18', '2026-12-16', ['14'])).toBe('3');
  expect(feeReminder('2026-12-15', '2026-12-16', ['14', '3'])).toBe('overdue');
  expect(feeReminder('2026-12-15', '2026-12-16', ['overdue'])).toBeNull();
  expect(feeReminder('2027-03-01', '2026-12-16', [])).toBeNull();
});

test('import CSV hlídá chyby a duplicity', () => {
  const r = parseMemberCsv('email;jméno;program;od\nA@x.cz;Anna Nová;ZT;2025-10-01\na@x.cz;Anna Nová\nšpatně;Bez mailu');
  expect(r.rows).toEqual([{ email: 'a@x.cz', full_name: 'Anna Nová', study_program: 'ZT', member_since: '2025-10-01' }]);
  expect(r.duplicates).toEqual([3]);
  expect(r.invalid).toEqual([4]);
});

test('skrytý modul: stránky 404 a API chráněné', async ({ request }) => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/041_community.sql'), 'utf8');
  expect(sql).toContain("values ('community', 'hidden')");
  for (const url of ['/api/community', '/api/admin/community', '/api/admin/community?export=stats']) expect([401, 404], url).toContain((await request.get(url)).status());
  for (const url of ['/api/community', '/api/admin/community', '/api/cron/community']) expect([401, 404], url).toContain((await request.post(url, { data: {} })).status());
  expect([401, 403, 404]).toContain((await request.post('/api/public/application', { data: {} })).status());
  { const r = await request.get('/cs/prihlaska'); expectNotPublic(r.status(), r.url(), '/cs/prihlaska'); }
});
