import { test, expect } from '@playwright/test';

/** Schránka důvěry – veřejná stránka a validace API bez živé DB. */
test.describe('TrustBox smoke', () => {
  test('public page renders', async ({ page }) => {
    const res = await page.goto('/cs/schranka-duvery', { waitUntil: 'domcontentloaded' });
    expect(res?.status() ?? 0).toBeLessThan(500);
    await expect(page.locator('body')).toBeVisible();
  });

  test('english page renders', async ({ page }) => {
    const res = await page.goto('/en/schranka-duvery', { waitUntil: 'domcontentloaded' });
    expect(res?.status() ?? 0).toBeLessThan(500);
  });

  test('thread lookup without token is rejected', async ({ request }) => {
    const res = await request.get('/api/trustbox/thread');
    expect([400, 429]).toContain(res.status());
  });

  test('thread reply without token is rejected', async ({ request }) => {
    const res = await request.post('/api/trustbox/thread', { data: { message: 'test' } });
    expect(res.status()).toBeGreaterThanOrEqual(400);
    expect(res.status()).toBeLessThan(500);
  });

  test('trust box admin API requires authentication', async ({ request }) => {
    const res = await request.get('/api/admin/trustbox/threads');
    expect([401, 403]).toContain(res.status());
  });
});
