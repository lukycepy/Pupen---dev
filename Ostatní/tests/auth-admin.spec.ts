import { test, expect } from '@playwright/test';

/**
 * Modul 1: Auth, Profily, RBAC a Admin Shell.
 * Testy běží i bez živé DB (CI s placeholder env): render auth stránek, 401 bez tokenu,
 * přesměrování nepřihlášeného z /admin a bezpečný auth callback.
 * Integrační scénář s přihlášeným adminem se spustí jen s E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD.
 */

const AUTH_PAGES = [
  { path: 'prihlaseni', cs: 'Přihlášení', en: 'Sign in' },
  { path: 'registrace', cs: 'Registrace', en: 'Sign up' },
  { path: 'obnova-hesla', cs: 'Obnova hesla', en: 'Password reset' },
  { path: 'ochrana-osobnich-udaju', cs: 'Zásady ochrany osobních údajů', en: 'Privacy policy' },
];

test.describe('Auth stránky (CZ/EN)', () => {
  for (const pageDef of AUTH_PAGES) {
    for (const lang of ['cs', 'en'] as const) {
      test(`/${lang}/${pageDef.path} se vykreslí`, async ({ page }) => {
        const res = await page.goto(`/${lang}/${pageDef.path}`, { waitUntil: 'domcontentloaded' });
        expect(res?.status()).toBe(200);
        await expect(page.getByRole('heading', { level: 1, name: pageDef[lang] })).toBeVisible();
      });
    }
  }

  test('registrace vyžaduje potvrzení zásad ochrany osobních údajů', async ({ page }) => {
    await page.goto('/cs/registrace', { waitUntil: 'domcontentloaded' });
    const checkbox = page.locator('input[name="privacy_ack"]');
    await expect(checkbox).toBeVisible();
    await expect(page.locator('a[href="/cs/ochrana-osobnich-udaju"]').first()).toBeVisible();
  });

  test('patička odkazuje na zásady ochrany osobních údajů', async ({ page }) => {
    await page.goto('/en', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('footer a[href="/en/ochrana-osobnich-udaju"]')).toBeVisible();
  });
});

test.describe('Admin API bez přihlášení vrací 401', () => {
  const endpoints: Array<{ method: 'get' | 'patch'; url: string }> = [
    { method: 'get', url: '/api/admin/overview' },
    { method: 'get', url: '/api/admin/users' },
    { method: 'patch', url: '/api/admin/users/00000000-0000-0000-0000-000000000000' },
    { method: 'get', url: '/api/admin/settings' },
    { method: 'patch', url: '/api/admin/settings' },
  ];
  for (const { method, url } of endpoints) {
    test(`${method.toUpperCase()} ${url}`, async ({ request }) => {
      const res = await request[method](url, method === 'patch' ? { data: {} } : undefined);
      expect(res.status()).toBe(401);
      expect((await res.json()).error).toBe('unauthorized');
    });
  }

  test('neplatný Bearer token nedostane data', async ({ request }) => {
    const res = await request.get('/api/admin/users', { headers: { Authorization: 'Bearer neplatny-token' } });
    expect([401, 500]).toContain(res.status());
  });

  test('cron retence audit logu bez tajemství vrací 401', async ({ request }) => {
    const res = await request.post('/api/cron/audit-retention');
    expect(res.status()).toBe(401);
  });
});

test.describe('Ochrana /admin a auth callback', () => {
  test('nepřihlášený je z /cs/admin přesměrován na přihlášení', async ({ page }) => {
    await page.goto('/cs/admin', { waitUntil: 'domcontentloaded' });
    // Bez DB konfigurace server ukáže chybový stav, s DB přesměruje na přihlášení.
    const redirected = /\/cs\/prihlaseni\?next=%2Fcs%2Fadmin/.test(page.url());
    if (!redirected) await expect(page.getByTestId('admin-state-error')).toBeVisible();
  });

  test('callback bez kódu vede na přihlášení s chybou', async ({ request }) => {
    const res = await request.get('/auth/callback?next=/en/prihlaseni', { maxRedirects: 0 });
    expect(res.status()).toBe(303);
    expect(res.headers()['location']).toBe('/en/prihlaseni?error=callback');
  });

  test('callback nepustí open redirect', async ({ request }) => {
    const res = await request.get('/auth/callback?code=abc&next=//evil.example/x', { maxRedirects: 0 });
    expect(res.status()).toBe(303);
    const location = res.headers()['location'];
    expect(location.startsWith('/')).toBe(true);
    expect(location.startsWith('//')).toBe(false);
    expect(location).toContain('code=abc');
  });
});

test.describe('Admin s přihlášeným účtem (integrační)', () => {
  test.skip(!process.env.E2E_ADMIN_EMAIL || !process.env.E2E_ADMIN_PASSWORD, 'Chybí E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD');

  test('admin se přihlásí a vidí záložky', async ({ page }) => {
    await page.goto('/cs/prihlaseni?next=%2Fcs%2Fadmin');
    await page.locator('input[name="identifier"]').fill(process.env.E2E_ADMIN_EMAIL!);
    await page.locator('input[name="password"]').fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
    await page.waitForURL(/\/cs\/admin/);
    await expect(page.getByRole('tablist')).toBeVisible();
    const tabs = page.getByRole('tab');
    expect(await tabs.count()).toBeGreaterThan(0);
    expect(await tabs.count()).toBeLessThanOrEqual(3);
  });
});
