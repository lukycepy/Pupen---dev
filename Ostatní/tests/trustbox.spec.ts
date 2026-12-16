import { test, expect } from '@playwright/test';
import { expectNotPublic } from './not-public';
import { CODE_RE, CZU_EMAIL_RE, normalizeCode, pendingInfoRequest, type TrustboxMessage } from '../../lib/trustbox';
import { decryptJson, encryptJson, generateCode, hashCode } from '../../lib/trustbox-crypto';

/**
 * Modul Schránka důvěry (migrace 014). Bez živé DB: modul je výchozí skrytý (CUST-001), stránky a veřejné API
 * vrací 404, admin API 401 bez tokenu. Kryptografie a validace se testují přímo.
 */

const UUID = '00000000-0000-0000-0000-000000000000';

async function visibleModules(request: import('@playwright/test').APIRequestContext) {
  const body = (await (await request.get('/api/site/modules')).json()) as { modules: string[] };
  return new Set(body.modules);
}

test.describe('Skrytý modul trustbox', () => {
  test('stránky vrací 404', async ({ page, request }) => {
    test.skip((await visibleModules(request)).has('trustbox'), 'modul trustbox je zapnutý');
    for (const path of ['/cs/schranka-duvery', '/en/schranka-duvery/podnet']) {
      const res = await page.goto(path, { waitUntil: 'domcontentloaded' });
      expectNotPublic(res?.status(), page.url(), path);
    }
  });

  test('veřejné API vrací 404 a noindex', async ({ request }) => {
    test.skip((await visibleModules(request)).has('trustbox'), 'modul trustbox je zapnutý');
    for (const path of ['/api/trustbox/reports', '/api/trustbox/thread', '/api/trustbox/messages', '/api/trustbox/attachments']) {
      const res = await request.post(path, { data: {} });
      expectNotPublic(res.status(), undefined, path);
      if (res.status() === 404) expect(res.headers()['x-robots-tag']).toContain('noindex');
    }
  });
});

test.describe('Admin API schránky bez tokenu → 401', () => {
  const endpoints: Array<{ method: 'get' | 'post' | 'patch' | 'delete'; path: string }> = [
    { method: 'get', path: '/api/admin/trustbox/reports' },
    { method: 'get', path: `/api/admin/trustbox/reports/${UUID}` },
    { method: 'patch', path: `/api/admin/trustbox/reports/${UUID}` },
    { method: 'delete', path: `/api/admin/trustbox/reports/${UUID}` },
    { method: 'post', path: `/api/admin/trustbox/reports/${UUID}/messages` },
    { method: 'get', path: `/api/admin/trustbox/attachments/${UUID}/0` },
    { method: 'get', path: '/api/admin/trustbox/handlers' },
    { method: 'post', path: '/api/admin/trustbox/handlers' },
    { method: 'delete', path: `/api/admin/trustbox/handlers/${UUID}` },
    { method: 'post', path: '/api/cron/trustbox' },
  ];
  for (const { method, path } of endpoints) {
    test(`${method.toUpperCase()} ${path}`, async ({ request }) => {
      const res = await request[method](path, method === 'get' || method === 'delete' ? {} : { data: {} });
      expect(res.status()).toBe(401);
    });
  }
});

test.describe('Šifrování a kód (SEC-011, ADM-004)', () => {
  test.beforeAll(() => {
    process.env.TRUSTBOX_ENCRYPTION_KEY ||= 'test-key-'.padEnd(64, 'x');
  });

  test('šifrování je náhodné a jde zpět', () => {
    const a = encryptJson({ text: 'Ahoj' });
    const b = encryptJson({ text: 'Ahoj' });
    expect(a).not.toBe(b);
    expect(a.startsWith('v1:')).toBe(true);
    expect(a).not.toContain('Ahoj');
    expect(decryptJson<{ text: string }>(a)).toEqual({ text: 'Ahoj' });
    expect(decryptJson(`${a.slice(0, -4)}AAAA`)).toBeNull();
  });

  test('kód má správný tvar a v DB je jen HMAC', () => {
    const code = generateCode();
    expect(CODE_RE.test(code)).toBe(true);
    expect(normalizeCode(code.toLowerCase().replace(/-/g, ' '))).toBe(code);
    expect(hashCode(code)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashCode(code)).not.toContain(code);
  });
});

test.describe('Validace', () => {
  test('jen e-mail ČZU', () => {
    expect(CZU_EMAIL_RE.test('xnovak@studenti.czu.cz')).toBe(true);
    expect(CZU_EMAIL_RE.test('novak@czu.cz')).toBe(true);
    expect(CZU_EMAIL_RE.test('novak@czu.cz.evil.com')).toBe(false);
    expect(CZU_EMAIL_RE.test('novak@gmail.com')).toBe(false);
  });

  test('otevřená výzva k doplnění zmizí po odpovědi', () => {
    const msg = (id: string, kind: TrustboxMessage['kind']): TrustboxMessage => ({ id, author: kind === 'info_request' ? 'staff' : 'reporter', kind, body: { fields: ['name'] }, images: 0, created_at: '' });
    expect(pendingInfoRequest([msg('1', 'message'), msg('2', 'info_request')])?.id).toBe('2');
    expect(pendingInfoRequest([msg('2', 'info_request'), msg('3', 'info_response')])).toBeNull();
  });
});
