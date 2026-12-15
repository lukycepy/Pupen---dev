import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** ADM-043: autosave konceptů je jen lokální (localStorage) a editory ho používají. */
test.describe('Autosave konceptů', () => {
  const hook = readFileSync('app/[lang]/admin/tabs/useDraftAutosave.tsx', 'utf8');
  test('koncept se neposílá na server', () => {
    expect(hook).toContain('localStorage');
    expect(hook).not.toMatch(/authFetch|fetch\(/);
  });
  test('články i akce hook používají a po uložení koncept mažou', () => {
    for (const f of ['NewsTab', 'EventsTab']) {
      const src = readFileSync(`app/[lang]/admin/tabs/${f}.tsx`, 'utf8');
      expect(src).toContain('useDraftAutosave');
      expect(src).toContain('draft.clear()');
      expect(src).toContain('{draft.notice}');
    }
  });
});
