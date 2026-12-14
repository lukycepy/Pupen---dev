import { test, expect } from '@playwright/test';

test.describe('Public routes (Design Shell)', () => {
  test('health endpoint answers with a known status', async ({ request }) => {
    const res = await request.get('/api/health');
    expect([200, 503]).toContain(res.status());
    const body = await res.json();
    expect(['ok', 'degraded', 'error']).toContain(body.status);
  });

  test('unknown page returns 404', async ({ page }) => {
    const res = await page.goto('/cs/tato-stranka-neexistuje-404', { waitUntil: 'domcontentloaded' });
    expect(res?.status()).toBe(404);
  });

  test('unknown API route returns 404', async ({ request }) => {
    const res = await request.get('/api/neexistuje');
    expect(res.status()).toBe(404);
  });
});
