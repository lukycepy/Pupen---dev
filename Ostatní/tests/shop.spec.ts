import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { DEFAULT_SHOP_CONFIG, isPreorder, variantSlots, waveSummary } from '../../lib/shop';
import { expectNotPublic } from './not-public';

const sql = () => readFileSync(path.join(process.cwd(), 'supabase/migrations/035_shop.sql'), 'utf8');

test('předobjednávky, balíčky a souhrn pro tiskárnu', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  expect(isPreorder({ preorder_wave: 'jaro', preorder_until: '2027-02-01T00:00:00Z' }, now)).toBe(true);
  expect(isPreorder({ preorder_wave: 'jaro', preorder_until: '2026-12-01T00:00:00Z' }, now)).toBe(false);
  expect(isPreorder({ preorder_wave: '', preorder_until: null }, now)).toBe(false);
  expect(variantSlots({ id: 'p', category: 'clothing', bundle_items: [] })).toEqual([{ product_id: 'p', qty: 1 }]);
  expect(variantSlots({ id: 'p', category: 'voucher', bundle_items: [] })).toEqual([]);
  const item = (label: string, qty: number, returned = 0) => ({ id: label, product_id: 'p', name: label, qty, unit_price: 1, preorder_wave: 'jaro', returned, components: [{ variant_id: 'v', qty: 1, label }] });
  expect(waveSummary([{ status: 'paid', items: [item('Tričko – M', 3, 1), item('Tričko – L', 8)] }, { status: 'cancelled', items: [item('Tričko – M', 5)] }], 'jaro')).toEqual([['Tričko – L', 8], ['Tričko – M', 2]]);
  expect(DEFAULT_SHOP_CONFIG.open).toBe(false);
});

test('migrace 035: skrytý modul a ceny i sklad počítá databáze', () => {
  const s = sql();
  expect(s).toContain("values ('shop', 'hidden')");
  for (const code of ['out_of_stock', 'invalid_coupon', 'invalid_voucher', 'members_only']) expect(s).toContain(`raise exception '${code}'`);
  expect(s).toContain("execute format('grant execute on function public.%s to service_role', f)");
  expect(s).toContain("check (match_type in ('registration', 'invoice', 'loan', 'manual', 'order'))");
});

test('skrytý e-shop není veřejný', async ({ page, request }) => {
  const res = await page.goto('/cs/eshop');
  expectNotPublic(res?.status(), page.url(), '/cs/eshop');
  // 404 jen dokud není nasazený nový build.
  expect([404, 401]).toContain((await request.get('/api/shop')).status());
  for (const url of ['/api/admin/shop', '/api/shop/my']) expect([401, 404], url).toContain((await request.get(url)).status());
  expect([401, 404]).toContain((await request.post('/api/cron/shop')).status());
  expect((await request.get(`/cs/eshop/objednavka/${'0'.repeat(64)}`)).status()).toBe(404);
});
