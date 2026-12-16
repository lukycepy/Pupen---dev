import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const css = () => readFileSync(path.join(process.cwd(), 'app/globals.css'), 'utf8');

test('mobilní pravidla administrace: 16px pole, dotykové cíle a žádné vodorovné přetečení', async ({ page }) => {
  const block = css().slice(css().indexOf('Pracovní plochy (administrace'));
  const rules = block.slice(block.indexOf('@media'));
  await page.setViewportSize({ width: 360, height: 700 });
  await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}button,select,input{font-size:12px}${rules}</style>
    <div class="workspace"><input id="i"><button id="b">A</button><button id="s" role="switch" style="height:24px">s</button>
    <p>velmidlouhaadresabezmezer.velmidlouhaadresabezmezer@example.invalid</p></div>`);
  expect(await page.locator('#i').evaluate((e) => getComputedStyle(e).fontSize)).toBe('16px');
  expect((await page.locator('#b').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await page.locator('#s').boundingBox())!.height).toBeLessThan(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
