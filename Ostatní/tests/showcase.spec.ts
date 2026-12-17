import { readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { expect, test } from '@playwright/test';
import { DEFAULT_SHOWCASE, SECTIONS, isSection, summarizeFinance } from '../../lib/showcase';
import { processPhoto } from '../../lib/showcase-server';
import { expectNotPublic } from './not-public';

test('výchozí stav je vypnutý a sekce se poznají jen podle seznamu', () => {
  expect(DEFAULT_SHOWCASE).toEqual({ season: 'none', finance_public: false, embed: false });
  expect(isSection('prvaci')).toBe(true);
  for (const x of ['__proto__', 'toString', 'neco']) expect(isSection(x), x).toBe(false);
  expect(Object.keys(SECTIONS)).toContain('schranka');
});

test('přehled hospodaření sčítá po kategoriích a storno se vyruší', () => {
  const s = summarizeFinance([{ amount: '100.10', category: 'tickets' }, { amount: 0.2, category: 'tickets' }, { amount: -50, category: 'rent' }, { amount: 10, category: 'gifts' }, { amount: -10, category: 'gifts' }]);
  expect(s).toEqual({ income: [{ category: 'tickets', amount: 100.3 }], expense: [{ category: 'rent', amount: 50 }] });
});

test('fotka se zmenší, ztratí metadata a dostane vodoznak', async () => {
  const input = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#000000' } }).jpeg().withMetadata({ exif: { IFD0: { Artist: 'x' } } }).toBuffer();
  const { full, thumb } = await processPhoto(input);
  const meta = await sharp(full).metadata();
  expect([meta.width, meta.exif]).toEqual([2560, undefined]);
  expect((await sharp(thumb).metadata()).width).toBe(480);
  const corner = await sharp(full).extract({ left: 2200, top: 1350, width: 360, height: 350 }).stats();
  expect(corner.channels.some((c) => c.max > 40)).toBe(true);
});

test('skrytý modul: stránky 404 a API chráněné', async ({ request }) => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/044_showcase.sql'), 'utf8');
  expect(sql).toContain("values ('showcase', 'hidden')");
  for (const url of ['/cs/objevuj', '/cs/objevuj/prvaci', '/cs/galerie', '/cs/hospodareni', '/cs/napady', '/embed/akce', '/api/gallery/neco/zip']) { const r = await request.get(url); expectNotPublic(r.status(), r.url(), url); }
  expect([401, 404]).toContain((await request.get('/api/admin/showcase')).status());
  for (const url of ['/api/admin/showcase', '/api/admin/showcase/photos']) expect([401, 404], url).toContain((await request.post(url, { data: {} })).status());
  expect((await request.post('/api/public/ideas', { data: {} })).status()).toBe(404);
});
