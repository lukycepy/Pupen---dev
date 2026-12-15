import { test, expect } from '@playwright/test';

test.describe('Design Shell smoke', () => {
  for (const lang of ['cs', 'en'] as const) {
    test(`/${lang} renders hero, prepared sections, navbar and footer`, async ({ page, request }) => {
      // Sekce Akce a Novinky se od Modulu 2 vykreslují jen u modulů viditelných pro návštěvníka.
      const { modules } = (await (await request.get('/api/site/modules')).json()) as { modules: string[] };
      const res = await page.goto(`/${lang}`, { waitUntil: 'domcontentloaded' });
      expect(res?.status()).toBe(200);
      await expect(page.locator('h1').first()).toBeVisible();
      for (const id of ['o-nas', 'kontakt']) {
        await expect(page.locator(`#${id}`)).toHaveCount(1);
      }
      await expect(page.locator('#akce')).toHaveCount(modules.includes('events') ? 1 : 0);
      await expect(page.locator('#novinky')).toHaveCount(modules.includes('news') ? 1 : 0);
      await expect(page.locator('nav').first()).toBeVisible();
      await expect(page.locator('footer')).toBeVisible();
    });
  }

  test('root redirects to a locale', async ({ page }) => {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page).toHaveURL(/\/(cs|en)$/);
  });

  test('language switch keeps the path', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/cs', { waitUntil: 'domcontentloaded' });
    await page.locator('a[hreflang="en"]:visible').first().click();
    await expect(page).toHaveURL(/\/en$/);
  });
});

test.describe('Theme smoke', () => {
  test('Theme toggle switches light -> dark -> light', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('pupen_theme', 'light');
    });
    await page.goto('/cs', { waitUntil: 'domcontentloaded' });

    const toggle = page.locator('[data-testid="accessibility-theme-toggle"]:visible, [data-testid="accessibility-theme-toggle-mobile"]:visible').first();
    await expect(toggle).toBeVisible();

    await toggle.click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect.poll(async () => page.evaluate(() => window.localStorage.getItem('pupen_theme'))).toBe('dark');

    await toggle.click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await expect.poll(async () => page.evaluate(() => window.localStorage.getItem('pupen_theme'))).toBe('light');
  });
});
