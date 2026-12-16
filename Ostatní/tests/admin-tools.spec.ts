import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { applyOverrides, isQuiet, maskEmail, mentions } from '../../lib/admin-tools';

test('tiché hodiny, zmínky a maskování adres', () => {
  expect([isQuiet(23, 22, 7), isQuiet(6, 22, 7), isQuiet(12, 22, 7), isQuiet(12, 9, 9)]).toEqual([true, true, false, false]);
  expect(mentions('Ahoj @Jana. a @petr_n, ne e@mail.cz')).toEqual(['jana', 'petr_n']);
  expect(maskEmail('jan.novak@example.invalid')).toBe('j***@example.invalid');
});

test('úprava textů mění jen existující textové klíče', () => {
  const dict = { nav: { home: 'Domů' }, list: ['a'] };
  const out = applyOverrides(dict, [{ key: 'nav.home', value: 'Úvod' }, { key: 'nav.nope', value: 'x' }, { key: '__proto__.polluted', value: 'x' }, { key: 'nav', value: 'x' }]);
  expect(out).toEqual({ nav: { home: 'Úvod' }, list: ['a'] });
  expect(dict.nav.home).toBe('Domů');
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
});

test('skrytý modul: API chráněné a neznámý krátký odkaz 404', async ({ request }) => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/043_admin_tools.sql'), 'utf8');
  expect(sql).toContain("values ('admintools', 'hidden')");
  for (const url of ['/api/admin/tools', '/api/admin/tools?export=archive', '/api/notifications', '/api/members/shifts']) expect([401, 404], url).toContain((await request.get(url)).status());
  for (const url of ['/api/admin/tools', '/api/admin/tools/bug', '/api/admin/tools/presence', '/api/cron/admin-tools', '/api/notifications']) expect([401, 404], url).toContain((await request.post(url, { data: {} })).status());
  expect((await request.get('/go/neexistuje-123')).status()).toBe(404);
});
