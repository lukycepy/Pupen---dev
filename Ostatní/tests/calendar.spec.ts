import { test, expect } from '@playwright/test';
import { expectNotPublic } from './not-public';
import {
  applyFilters,
  dateWarnings,
  dedupeKey,
  draftToColumns,
  entryToItem,
  filtersFromParams,
  filtersToParams,
  findCollisions,
  monthGrid,
  normalizeEntry,
  pragueToIso,
  toPragueDayTime,
  type CalendarItem,
} from '../../lib/calendar';
import { extractDrafts, parseIcs, parseQuickText } from '../../lib/calendar-parse';

/**
 * Modul Kalendář (migrace 013). Běží i bez živé DB: modul je výchozí skrytý (CUST-001), takže stránky vrací 404,
 * veřejné API 404 a admin API 401 bez tokenu. Čisté funkce (parser, časová zóna, kolize) se testují přímo.
 */

const UUID = '00000000-0000-0000-0000-000000000000';

async function visibleModules(request: import('@playwright/test').APIRequestContext) {
  const body = (await (await request.get('/api/site/modules')).json()) as { modules: string[] };
  return new Set(body.modules);
}

test.describe('Skrytý modul calendar', () => {
  test('/cs/kalendar a tisk vrací 404', async ({ page, request }) => {
    test.skip((await visibleModules(request)).has('calendar'), 'modul calendar je zapnutý');
    for (const path of ['/cs/kalendar', '/en/kalendar/tisk?m=2027-01']) {
      const res = await page.goto(path, { waitUntil: 'domcontentloaded' });
      expectNotPublic(res?.status(), page.url(), path);
    }
  });

  test('veřejné JSON API a .ics feed vrací 404', async ({ request }) => {
    test.skip((await visibleModules(request)).has('calendar'), 'modul calendar je zapnutý');
    expect((await request.get('/api/calendar')).status()).toBe(404);
    expect((await request.get('/api/calendar/ics?kat=event')).status()).toBe(404);
  });

  test('Navbar neodkazuje na kalendář', async ({ page, request }) => {
    test.skip((await visibleModules(request)).has('calendar'), 'modul calendar je zapnutý');
    await page.goto('/cs', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('a[href="/cs/kalendar"]')).toHaveCount(0);
  });

  test('zdroj importu s neplatným ID vrací 404', async ({ request }) => {
    expect((await request.get('/api/calendar/sources/neplatne')).status()).toBe(404);
  });
});

test.describe('Admin API kalendáře bez tokenu → 401', () => {
  const endpoints: Array<{ method: 'get' | 'post' | 'patch' | 'delete'; path: string }> = [
    { method: 'get', path: '/api/admin/calendar/entries' },
    { method: 'post', path: '/api/admin/calendar/entries' },
    { method: 'patch', path: `/api/admin/calendar/entries/${UUID}` },
    { method: 'delete', path: `/api/admin/calendar/entries/${UUID}` },
    { method: 'post', path: '/api/admin/calendar/entries/bulk' },
    { method: 'get', path: '/api/admin/calendar/imports' },
    { method: 'post', path: '/api/admin/calendar/imports' },
    { method: 'post', path: '/api/admin/calendar/imports/preview' },
    { method: 'post', path: `/api/admin/calendar/imports/${UUID}/rollback` },
  ];
  for (const { method, path } of endpoints) {
    test(`${method.toUpperCase()} ${path}`, async ({ request }) => {
      const res = await request[method](path, method === 'get' || method === 'delete' ? {} : { data: {} });
      expect(res.status()).toBe(401);
    });
  }
});

test.describe('Časová zóna Europe/Prague (CAL-028)', () => {
  test('zimní a letní čas', () => {
    expect(pragueToIso('2026-12-01', '12:00')).toBe('2026-12-01T11:00:00.000Z');
    expect(pragueToIso('2026-07-01', '12:00')).toBe('2026-07-01T10:00:00.000Z');
    expect(toPragueDayTime('2026-10-25T00:30:00Z')).toEqual({ day: '2026-10-25', time: '02:30' });
  });

  test('měsíční mřížka začíná pondělím a má celé týdny', () => {
    const grid = monthGrid('2027-02');
    expect(grid[0]).toBe('2027-02-01');
    expect(grid.length % 7).toBe(0);
  });

  test('celodenní položka se ukládá jako data bez času (CAL-027)', () => {
    expect(draftToColumns({ startDay: '2027-01-04', endDay: '2027-02-14', startTime: null, endTime: null })).toMatchObject({ all_day: true, start_date: '2027-01-04', end_date: '2027-02-14', starts_at: null });
  });
});

test.describe('Vytěžování termínů (CAL-006/033/034/042)', () => {
  const today = '2026-12-15';

  test('rychlé přidání přirozeným textem', () => {
    const d = parseQuickText('Schůze zítra 18:00 A341', today);
    expect(d).toMatchObject({ title: 'Schůze', startDay: '2026-12-16', startTime: '18:00', room_key: 'A341', category: 'meeting' });
    expect(parseQuickText('pátek 19:00 Pub kvíz Klub B?', today)).toMatchObject({ startDay: '2026-12-18', room_key: 'KLUB_B', is_tentative: true });
    expect(parseQuickText('bez data', today)).toBeNull();
  });

  test('řádky harmonogramu: rozsahy, rok, kategorie, pozadí', () => {
    const drafts = extractDrafts(
      ['Zimní semestr – výuka 22. 9. 2026 – 19. 12. 2026\nZkouškové období: 4. 1. – 14. 2. 2027\nImatrikulace 15. října 2026 v 10:00 Aula\nRektorský den 18. 11. 2026 (předběžně)'],
      { today, category: 'auto', scope: 'fappz' },
    );
    expect(drafts).toHaveLength(4);
    expect(drafts[0]).toMatchObject({ startDay: '2026-09-22', endDay: '2026-12-19', is_background: true, category: 'academic' });
    expect(drafts[1]).toMatchObject({ startDay: '2027-01-04', endDay: '2027-02-14' });
    expect(drafts[2]).toMatchObject({ title: 'Imatrikulace', startTime: '10:00', room_key: 'AULA' });
    expect(drafts[3]).toMatchObject({ title: 'Rektorský den', is_tentative: true, category: 'holiday' });
  });

  test('import .ics: UTC časy, celodenní DTEND exkluzivní, zrušené se přeskočí', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT', 'UID:a', 'SUMMARY:Test\\, a', 'DTSTART:20270110T170000Z', 'DTEND:20270110T190000Z', 'END:VEVENT',
      'BEGIN:VEVENT', 'SUMMARY:Celodenní', 'DTSTART;VALUE=DATE:20270201', 'DTEND;VALUE=DATE:20270203', 'END:VEVENT',
      'BEGIN:VEVENT', 'SUMMARY:Zrušeno', 'STATUS:CANCELLED', 'DTSTART;VALUE=DATE:20270201', 'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const drafts = parseIcs(ics, { category: 'auto', scope: 'czu' });
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toMatchObject({ title: 'Test, a', startTime: '18:00', endTime: '20:00', external_uid: 'a' });
    expect(drafts[1]).toMatchObject({ startDay: '2027-02-01', endDay: '2027-02-02', startTime: null });
  });

  test('kontrola rozumnosti dat (CAL-043) a deduplikace (CAL-007)', () => {
    expect(dateWarnings('1970-01-01', '1970-01-01', today)).toContain('year_out_of_range');
    expect(dateWarnings('2026-12-20', '2026-12-10', today)).toContain('end_before_start');
    expect(dedupeKey('Schůze  výboru!', '2027-01-05', '18:00', 'pupen')).toBe(dedupeKey('schuze vyboru', '2027-01-05', '18:00', 'pupen'));
  });
});

test.describe('Filtry, URL a kolize (CAL-002/013/030/040)', () => {
  const item = (id: string, patch: Record<string, unknown>): CalendarItem =>
    entryToItem(
      normalizeEntry({ id, title_cs: id, category: 'meeting', scope: 'pupen', audience: 'public', all_day: false, starts_at: '2027-01-05T17:00:00Z', ends_at: '2027-01-05T19:00:00Z', ...patch }),
    ) as CalendarItem;

  test('kolize ve stejné místnosti i ve stejný čas', () => {
    const a = item('a', { room_key: 'A341' });
    const b = item('b', { room_key: 'A341', starts_at: '2027-01-05T18:00:00Z', ends_at: '2027-01-05T20:00:00Z' });
    const c = item('c', { starts_at: '2027-01-06T18:00:00Z', ends_at: null });
    expect(findCollisions([a, b, c])).toEqual([{ a: a.key, b: b.key, reason: 'room' }]);
  });

  test('filtry jdou do URL a zpět, archiv skrývá proběhlé', () => {
    const filters = { q: 'schůze', categories: ['meeting' as const], scopes: ['fappz' as const], rooms: ['A341' as const], tags: ['vybor'], archive: true };
    const params = filtersToParams(filters);
    expect(filtersFromParams((k) => params.get(k))).toEqual(filters);
    const past = item('past', { starts_at: '2020-01-01T10:00:00Z', ends_at: null });
    expect(applyFilters([past], { ...filters, q: '', categories: [], scopes: [], rooms: [], tags: [], archive: false }, '2026-12-15')).toHaveLength(0);
  });
});
