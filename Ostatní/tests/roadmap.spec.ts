import { expect, test } from '@playwright/test';

test('zrcadlo roadmapy bere jen nehotové položky (DEV-047)', async () => {
  const { openItems } = await import('../scripts/roadmap-issues.mjs');
  const md = '- `[DONE]` **AA-001** (X) Hotovo — a\n- `[TODO-2]` **DEV-047** (Vývoj) Issues jako zrcadlo — Zadání: …\n- `[EXCLUDED]` **BB-002** (Y) Ne';
  expect(openItems(md)).toEqual([{ id: 'DEV-047', title: 'DEV-047: Issues jako zrcadlo' }]);
});
