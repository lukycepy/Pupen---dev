import { test, expect } from '@playwright/test';
import { NextRequest } from 'next/server';
import { parseIpWhitelist, whitelistState } from '../../lib/site-settings';
import { proxy } from '../../proxy';

/** Plánování IP whitelistu a obejití pro lokální testy. Bez serveru a bez DB. */

test.describe('Časování whitelistu', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const h = (n: number) => new Date(now + n * 3_600_000).toISOString();

  test('stavy odznaku', () => {
    expect(whitelistState({ enabled: false, starts_at: null, ends_at: null }, now)).toBe('off');
    expect(whitelistState({ enabled: true, starts_at: null, ends_at: null }, now)).toBe('active');
    expect(whitelistState({ enabled: true, starts_at: h(1), ends_at: null }, now)).toBe('scheduled');
    expect(whitelistState({ enabled: true, starts_at: h(-1), ends_at: h(1) }, now)).toBe('active_until');
    expect(whitelistState({ enabled: true, starts_at: null, ends_at: h(-1) }, now)).toBe('expired');
  });

  test('zpětná kompatibilita se starým tvarem a expirace IP', () => {
    const legacy = parseIpWhitelist({ enabled: true, ips: ['1.2.3.4'] });
    expect(legacy).toMatchObject({ enabled: true, ips: ['1.2.3.4'], starts_at: null, ends_at: null });
    expect(legacy.ip_rules).toEqual([{ ip: '1.2.3.4', expires_at: null }]);
    const cfg = parseIpWhitelist({ enabled: true, ip_rules: [{ ip: '1.1.1.1' }, { ip: '2.2.2.2', label: 'Kolega', expires_at: '2020-01-01T00:00:00Z' }] });
    expect(cfg.ips).toEqual(['1.1.1.1']);
    expect(cfg.ip_rules).toHaveLength(2);
    expect(parseIpWhitelist(null)).toMatchObject({ enabled: false, ips: [] });
  });
});

test.describe('Proxy: obejití pro lokální testy', () => {
  const SECRET = 'test-secret-0123456789';
  const realFetch = globalThis.fetch;
  const realEnv = { ...process.env };

  test.beforeAll(() => {
    Object.assign(process.env, { PUPEN_SANDBOX: '1', CRON_SECRET: SECRET, NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' });
    // DB: každá IP je zablokovaná.
    globalThis.fetch = (async (input: RequestInfo | URL) => (String(input).includes('check_sandbox_ip') ? Response.json(false) : new Response('{}', { status: 500 }))) as typeof fetch;
  });
  test.afterAll(() => {
    globalThis.fetch = realFetch;
    process.env = realEnv;
  });

  const call = (url: string, headers: Record<string, string> = {}) => proxy(new NextRequest(url, { headers: { accept: 'application/json', ...headers } }));

  test('přímý loopback projde, podvržená IP ne', async () => {
    expect((await call('http://127.0.0.1:3001/api/x')).status).not.toBe(403);
    expect((await call('http://127.0.0.1:3001/api/x', { 'x-forwarded-for': '1.2.3.4' })).status).toBe(403);
    expect((await call('http://127.0.0.1:3001/api/x', { 'x-real-ip': '1.2.3.4' })).status).toBe(403);
    expect((await call('http://127.0.0.1:3001/api/x', { 'x-force-ip-check': '1' })).status).toBe(403);
  });

  test('hlavička x-pupen-test-bypass musí odpovídat CRON_SECRET', async () => {
    const url = 'https://sandbox.pupen.org/api/x';
    const ip = { 'x-forwarded-for': '1.2.3.4' };
    expect((await call(url, ip)).status).toBe(403);
    expect((await call(url, { ...ip, 'x-pupen-test-bypass': 'wrong' })).status).toBe(403);
    expect((await call(url, { ...ip, 'x-pupen-test-bypass': SECRET })).status).not.toBe(403);
    expect((await call(url, { ...ip, 'x-pupen-test-bypass': SECRET, 'x-force-ip-check': '1' })).status).toBe(403);
  });
});
