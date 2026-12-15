import { test, expect } from '@playwright/test';
import { filterPalette, normalizeSearch } from '../../app/[lang]/admin/CommandPalette';

/** ADM-033: hledání v command palette ignoruje diakritiku a velikost písmen. */
test.describe('Command palette', () => {
  const items = [{ label: 'Nástěnka' }, { label: 'Akce' }, { label: 'Uživatelé & role' }];
  test('normalizace a filtr', () => {
    expect(normalizeSearch('  Ž Ů ')).toBe('z u');
    expect(filterPalette(items, 'nasten').map((i) => i.label)).toEqual(['Nástěnka']);
    expect(filterPalette(items, 'UZIV')).toHaveLength(1);
    expect(filterPalette(items, '')).toHaveLength(3);
    expect(filterPalette(items, 'xyz')).toHaveLength(0);
  });
});
