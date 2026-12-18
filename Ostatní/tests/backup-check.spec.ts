import { expect, test } from '@playwright/test';
import { evaluateBackup } from '../../lib/backup-check';

test('kontrola záloh: stáří, selhání a velikost', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  expect(evaluateBackup(null, null, now).state).toBe('none');
  expect(evaluateBackup({ at: '2026-12-18T03:00:00Z', ok: true }, 5_000_000, now).state).toBe('ok');
  expect(evaluateBackup({ at: '2026-12-16T03:00:00Z', ok: true }, 5_000_000, now).state).toBe('stale');
  expect(evaluateBackup({ at: '2026-12-18T03:00:00Z', ok: false }, 5_000_000, now).state).toBe('failed');
  expect(evaluateBackup({ at: '2026-12-18T03:00:00Z', ok: true }, 100, now).state).toBe('small');
});
