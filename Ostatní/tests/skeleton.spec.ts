import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** DEV-043: skeleton loadery respektují přístupnost a tmavý režim. */
test('Skeleton: čtečka dostane text, animace jen bez omezení pohybu, dark protějšky', () => {
  const src = readFileSync('app/components/ui/Skeleton.tsx', 'utf8');
  expect(src).toContain('role="status"');
  expect(src).toContain('sr-only');
  expect(src).toContain('motion-safe:animate-pulse');
  expect(src).toContain('dark:bg-stone-800');
  expect(readFileSync('app/[lang]/admin/tabs/shared.tsx', 'utf8')).toContain('<Skeleton />');
});
