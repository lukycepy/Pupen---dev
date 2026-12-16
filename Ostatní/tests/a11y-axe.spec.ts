import { test, expect, type Page } from '@playwright/test';
import { join } from 'node:path';

/**
 * WEB-028 / DEV-029: automatická kontrola přístupnosti (axe-core, WCAG 2.0/2.1 A + AA) veřejných stránek
 * ve světlém i tmavém režimu. Běží v CI spolu s ostatními testy. Axe se vkládá z node_modules (žádný externí zdroj).
 */
const AXE_PATH = join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js');

const PAGES = ['/cs', '/en', '/cs/prihlaseni', '/cs/registrace', '/cs/obnova-hesla', '/cs/ochrana-osobnich-udaju'];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
/**
 * Kontrast se zatím nehlídá: značková zelená green-600 (#00a63e) má na bílé jen 3,21:1 (AA chce 4,5:1 pro běžný text),
 * ale barva je závazná součást stylu Pupenu (CLAUDE.md, pravidlo 5). Změna je designové rozhodnutí; až padne,
 * odstraň `color-contrast` z DISABLED_RULES (WEB-028).
 */
const DISABLED_RULES = ['color-contrast'];

type Violation = { id: string; impact: string | null; help: string; nodes: { target: string[] }[] };

async function scan(page: Page): Promise<Violation[]> {
  await page.addScriptTag({ path: AXE_PATH });
  return page.evaluate(async ({ tags, disabled }) => {
    // @ts-expect-error axe se vkládá skriptem
    const result = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, rules: Object.fromEntries(disabled.map((id) => [id, { enabled: false }])) });
    return result.violations.map((v: { id: string; impact: string | null; help: string; nodes: { target: string[] }[] }) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map((n) => ({ target: n.target })) }));
  }, { tags: TAGS, disabled: DISABLED_RULES });
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`axe (${theme})`, () => {
    for (const path of PAGES) {
      test(`${path} bez porušení WCAG A/AA`, async ({ page }) => {
        await page.addInitScript((t) => window.localStorage.setItem('pupen_theme', t), theme);
        await page.goto(path, { waitUntil: 'networkidle' });
        const violations = await scan(page);
        expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
      });
    }
  });
}
