import { expect, test } from '@playwright/test';

/**
 * Vizuální regrese (DEV-041) pro velké redesigny: před úpravou `VISUAL=1 npx playwright test visual --update-snapshots`,
 * po úpravě `VISUAL=1 npx playwright test visual`. Běžně se přeskakuje.
 */
test.skip(!process.env.VISUAL, 'jen na vyžádání (VISUAL=1)');

for (const scheme of ['light', 'dark'] as const) {
  for (const url of ['/cs', '/en', '/cs/prihlaseni', '/cs/ochrana-osobnich-udaju']) {
    test(`${scheme} ${url}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveScreenshot(`${scheme}${url.replace(/\//g, '-')}.png`, { fullPage: true, maxDiffPixelRatio: 0.01 });
    });
  }
}
