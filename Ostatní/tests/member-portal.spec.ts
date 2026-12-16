import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { MEMBER_SECTIONS, parseMemberSection } from '../../lib/member-sections';
import { expectNotPublic } from './not-public';

/**
 * Členský portál /clen. Regrese: HTTP 500 „MEMBER_SECTIONS.includes is not a function“ (16. 12. 2026).
 * Příčina: konstanta exportovaná z 'use client' modulu (MemberShell.tsx) a použitá v serverové stránce;
 * server místo pole dostal klientskou referenci.
 */
test.describe('Členský portál /clen', () => {
  test('sekce z URL: platná, neplatná, pole i chybějící hodnota', () => {
    expect(Array.isArray(MEMBER_SECTIONS)).toBe(true);
    expect(parseMemberSection('vstupenky')).toBe('vstupenky');
    expect(parseMemberSection(['adresar', 'profil'])).toBe('adresar');
    expect(parseMemberSection('neexistuje')).toBe('prehled');
    expect(parseMemberSection(undefined)).toBe('prehled');
  });

  for (const path of ['/cs/clen', '/en/clen', '/cs/clen?sekce=vstupenky', '/cs/clen?sekce=nesmysl']) {
    test(`${path} nevrací 500`, async ({ page }) => {
      const res = await page.goto(path, { waitUntil: 'domcontentloaded' });
      expect(res?.status()).toBeLessThan(500);
      // Skrytý modul = 404, modul jen pro členy = přihlášení; stránka se vykreslí, ne chybová obrazovka.
      expectNotPublic(res?.status(), page.url(), path);
    });
  }
});

/**
 * Obecná pojistka proti stejné chybě: serverový soubor (bez 'use client') nesmí z 'use client' modulu importovat
 * hodnotu, která není komponenta (konstanty, objekty, funkce). Typy a komponenty (PascalCase) jsou v pořádku.
 */
test('serverové soubory neimportují konstanty z klientských modulů', () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(name)) files.push(full);
    }
  };
  walk('app');
  walk('lib');
  const isClient = (p: string) => /^\s*['"]use client['"]/.test(readFileSync(p, 'utf8'));
  const resolve = (from: string, spec: string): string | null => {
    const base = spec.startsWith('@/') ? spec.slice(2) : spec.startsWith('.') ? normalize(join(dirname(from), spec)) : null;
    if (!base) return null;
    for (const ext of ['.tsx', '.ts', '/index.tsx', '/index.ts']) if (existsSync(base + ext)) return base + ext;
    return null;
  };
  const problems: string[] = [];
  for (const file of files) {
    if (isClient(file)) continue;
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/import\s+(?!type\b)([^;]*?)\s+from\s+'([^']+)'/g)) {
      const target = resolve(file, m[2]);
      if (!target || !isClient(target)) continue;
      const named = /\{([^}]*)\}/.exec(m[1]);
      if (!named) continue;
      const values = named[1]
        .split(',')
        .map((n) => n.trim())
        .filter((n) => n && !n.startsWith('type ') && !/^[A-Z][a-z]/.test(n.split(' as ')[0]));
      if (values.length) problems.push(`${file} ← ${target}: ${values.join(', ')}`);
    }
  }
  expect(problems).toEqual([]);
});
