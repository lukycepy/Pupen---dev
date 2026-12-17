import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { DEFAULT_INTEGRATIONS, isCzuEmail, isPrivateAddress, parseCnbRates, parseYoutubeFeed } from '../../lib/integrations';
import { expectNotPublic } from './not-public';

test('vše vypnuté, e-mail jen ČZU a webhooky jen na veřejné adresy', () => {
  expect(DEFAULT_INTEGRATIONS).toEqual({ youtube_channel: '', czu_verification: false, public_api: false, meta_publish: false });
  expect(isCzuEmail('xnovak001@studenti.czu.cz')).toBe(true);
  for (const e of ['a@czu.cz.evil.com', 'a@notczu.cz', 'a@gmail.com']) expect(isCzuEmail(e), e).toBe(false);
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1']) expect(isPrivateAddress(ip), ip).toBe(true);
  for (const ip of ['8.8.8.8', '2606:4700:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false);
});

test('čtení YouTube RSS a kurzů ČNB', () => {
  expect(parseYoutubeFeed('<entry><yt:videoId>abc123XYZ_-</yt:videoId><title>A &amp; B</title><published>2026-12-01T10:00:00Z</published></entry>')).toEqual([{ id: 'abc123XYZ_-', title: 'A & B', published: '2026-12-01T10:00:00Z' }]);
  expect(parseCnbRates('16.12.2026 #243\nzemě|měna|množství|kód|kurz\nEMU|euro|1|EUR|24,305\n')).toEqual([{ country: 'EMU', currency: 'euro', amount: 1, code: 'EUR', rate: 24.305 }]);
});

test('skrytý modul: API nedostupné a správa chráněná', async ({ request }) => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/042_integrations.sql'), 'utf8');
  expect(sql).toContain("values ('integrations', 'hidden')");
  for (const url of ['/api/v1/events', '/api/v1/articles', '/api/v1/stats', '/api/v1/openapi.json']) expect([401, 403, 404], url).toContain((await request.get(url)).status());
  for (const url of ['/cs/stav', '/cs/videa']) { const r = await request.get(url); expectNotPublic(r.status(), r.url(), url); }
  for (const url of ['/api/admin/integrations', '/api/me/czu']) expect([401, 404], url).toContain((await request.get(url)).status());
  for (const url of ['/api/admin/integrations', '/api/cron/integrations', '/api/me/czu']) expect([401, 404], url).toContain((await request.post(url, { data: {} })).status());
});
