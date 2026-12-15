import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { parseGdprSelfService, parsePublicSettings } from '../../lib/site-settings';
import { RECEIPT_RE, normalizeQuestion, windowExpired } from '../../lib/voting';

/**
 * Doplňky Modulů 1, 3 a 4 z docs/v3-audit-checklist.md (migrace 012): GDPR samoobsluha (SEC-013/014),
 * připomínky a storno nezaplacených registrací (EVT-017/030), hromadná zpráva účastníkům (EVT-029/049),
 * časové okno, změna hlasu, potvrzení a upozornění nehlasujícím (VOT-007/008/026/027).
 * Běží bez živé DB: kontroluje guardy (401), výchozí vypnuté hodnoty (CUST-001) a čisté funkce.
 */

const UUID = '00000000-0000-0000-0000-000000000000';
const migration = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/012_audit_todo1_extensions.sql'), 'utf8');

test.describe('API bez tokenu → 401', () => {
  const endpoints: Array<{ method: 'get' | 'post'; path: string }> = [
    { method: 'get', path: '/api/me/export' },
    { method: 'post', path: '/api/me/erase' },
    { method: 'post', path: '/api/voting/receipt' },
    { method: 'post', path: `/api/admin/events/${UUID}/notify` },
  ];
  for (const { method, path: url } of endpoints) {
    test(`${method.toUpperCase()} ${url}`, async ({ request }) => {
      const res = await request[method](url, method === 'get' ? undefined : { data: {} });
      expect(res.status()).toBe(401);
    });
  }
});

test.describe('Cron endpointy bez CRON_SECRET → 401', () => {
  for (const url of ['/api/cron/voting', '/api/cron/events-notifications']) {
    test(`POST ${url}`, async ({ request }) => {
      const res = await request.post(url, { headers: { Authorization: 'Bearer spatny-token' } });
      expect(res.status()).toBe(401);
    });
  }
});

test.describe('CUST-001: nové volby jsou výchozí vypnuté', () => {
  test('GDPR samoobsluha bez nastavení = vypnuto', () => {
    expect(parseGdprSelfService(undefined)).toEqual({ export: false, erase: false });
    expect(parseGdprSelfService({ export: 'yes', erase: 1 })).toEqual({ export: false, erase: false });
    expect(parsePublicSettings([]).gdpr_self_service).toEqual({ export: false, erase: false });
  });

  test('migrace 012 vkládá vypnuté výchozí hodnoty', () => {
    expect(migration).toContain('remind_non_voters boolean not null default false');
    expect(migration).toContain('allow_vote_change boolean not null default false');
    expect(migration).toContain('reminders_enabled boolean not null default false');
    expect(migration).toMatch(/add column if not exists payment_due_days integer;/);
    expect(migration).toContain(`'{"export": false, "erase": false}'`);
    expect(migration).not.toMatch(/^\s*(begin|commit)\s*;/im);
  });

  test('změna hlasu je u tajného hlasování zakázaná i v DB', () => {
    expect(migration).toContain('check (not (allow_vote_change and is_secret))');
  });

  test('veřejné API nastavení neprozradí víc než příznaky samoobsluhy', async ({ request }) => {
    const res = await request.get('/api/site/settings');
    expect(res.ok()).toBeTruthy();
    const body = (await res.json()) as { gdpr_self_service?: unknown };
    expect(body.gdpr_self_service).toEqual({ export: expect.any(Boolean), erase: expect.any(Boolean) });
  });
});

test.describe('Hlasování: čisté funkce', () => {
  test('časové okno', () => {
    const now = Date.parse('2026-12-15T12:00:00Z');
    expect(windowExpired({ closes_at: null }, now)).toBe(false);
    expect(windowExpired({ closes_at: '2026-12-15T11:59:59Z' }, now)).toBe(true);
    expect(windowExpired({ closes_at: '2026-12-15T12:00:01Z' }, now)).toBe(false);
  });

  test('normalizeQuestion doplní výchozí hodnoty nových sloupců', () => {
    const q = normalizeQuestion({ id: UUID, options: [], max_choices: 1 });
    expect(q.allow_vote_change).toBe(false);
    expect(q.opens_at).toBeNull();
    expect(q.closes_at).toBeNull();
  });

  test('formát potvrzení', () => {
    expect(RECEIPT_RE.test('a'.repeat(64))).toBe(true);
    expect(RECEIPT_RE.test('A'.repeat(64))).toBe(false);
    expect(RECEIPT_RE.test('a'.repeat(63))).toBe(false);
  });
});

test('stránka Ochrana osobních údajů se renderuje (panel Moje data jen po přihlášení a zapnutí)', async ({ page }) => {
  const res = await page.goto('/cs/ochrana-osobnich-udaju', { waitUntil: 'domcontentloaded' });
  expect(res?.status()).toBe(200);
  await expect(page.getByRole('button', { name: 'Smazat účet' })).toHaveCount(0);
});
