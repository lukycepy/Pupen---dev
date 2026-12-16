import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

test('do košíku nepatří akce s vlastními otázkami, pravidly ani lhůtou splatnosti (SHP-019)', () => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/053_shop_tickets.sql'), 'utf8');
  expect(sql).toContain('shop_orders_sync_tickets');
  expect(sql).toContain('revoke all on function public.shop_attach_ticket(uuid, uuid) from public, anon, authenticated');
  const source = readFileSync(path.join(process.cwd(), 'lib/shop-tickets.ts'), 'utf8');
  expect(source).toContain('empty(e.custom_fields) && empty(e.registration_rules) && !e.payment_due_days');
});

test('skrytý e-shop nenabízí vstupenky ani nepřijme objednávku', async ({ request }) => {
  expect((await request.get('/api/shop')).status()).toBe(404);
  expect([404, 429]).toContain((await request.post('/api/shop', { data: { tickets: ['00000000-0000-4000-8000-000000000000'] } })).status());
});
