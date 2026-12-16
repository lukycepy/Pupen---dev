import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { DEFAULT_INV_CONFIG, csvCell, isOverdue, isQuarterHour, loanDays, loanPrice } from '../../lib/inventory';
import { expectNotPublic } from './not-public';

const sql = () => readFileSync(path.join(process.cwd(), 'supabase/migrations/033_inventory.sql'), 'utf8');

test('půjčovné, kauce, termíny a CSV', () => {
  const item = { price_member_czk: 10, price_external_czk: 50, deposit_czk: 200 };
  expect(loanPrice([{ qty: 2, item }], 3, true)).toEqual({ fee: 60, deposit: 400 });
  expect(loanPrice([{ qty: 1, item }], 1, false)).toEqual({ fee: 50, deposit: 200 });
  expect(loanDays('2027-01-01T10:00:00Z', '2027-01-02T11:00:00Z')).toBe(2);
  expect(isQuarterHour('2027-01-01T10:45:00Z')).toBe(true);
  expect(isQuarterHour('2027-01-01T10:40:00Z')).toBe(false);
  expect(isOverdue({ status: 'issued', ends_at: '2020-01-01T00:00:00Z' })).toBe(true);
  expect(isOverdue({ status: 'returned', ends_at: '2020-01-01T00:00:00Z' })).toBe(false);
  expect(csvCell('=1+1')).toBe('"\'=1+1"');
  expect(DEFAULT_INV_CONFIG.iban).toBe('');
});

test('migrace 033: skrytý modul, RLS bez veřejných práv, souběh hlídá databáze', () => {
  const s = sql();
  expect(s).toContain("values ('inventory', 'hidden')");
  expect(s).toContain('revoke all on public.inv_items, public.inv_loans, public.inv_loan_items, public.inv_log, public.inv_wishlist from anon, authenticated');
  for (const code of ['unavailable', 'overdue_block', 'too_many_loans']) expect(s).toContain(`raise exception '${code}'`);
  expect(s).toContain('for update');
});

test('skrytá půjčovna není veřejná a admin API chce přihlášení', async ({ page, request }) => {
  const res = await page.goto('/cs/pujcovna');
  expectNotPublic(res?.status(), page.url(), '/cs/pujcovna');
  expectNotPublic((await request.get('/api/inventory')).status(), undefined, '/api/inventory');
  // 404 jen dokud není nasazený nový build.
  for (const url of ['/api/inventory/my', '/api/admin/inventory', '/api/admin/inventory/export']) expect([401, 404], url).toContain((await request.get(url)).status());
  expect([401, 404]).toContain((await request.post('/api/cron/inventory')).status());
});
