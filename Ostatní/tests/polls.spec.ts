import { test, expect } from '@playwright/test';
import { expectNotPublic } from './not-public';
import { buildPollChartSvg, canSeeResults, isPollOpen, pollWinner, rankedResults, scaleAverage, scaleOptions, type PollOption } from '../../lib/polls';

/** Modul Veřejné ankety (migrace 016): skrytý modul → 404, admin API → 401, čisté funkce. */

const UUID = '00000000-0000-0000-0000-000000000000';

async function visibleModules(request: import('@playwright/test').APIRequestContext) {
  const body = (await (await request.get('/api/site/modules')).json()) as { modules: string[] };
  return new Set(body.modules);
}

test.describe('Skrytý modul polls', () => {
  test('veřejné API vrací 404', async ({ request }) => {
    test.skip((await visibleModules(request)).has('polls'), 'modul polls je zapnutý');
    expectNotPublic((await request.get('/api/polls')).status());
    expectNotPublic((await request.get('/api/polls/test')).status());
    expectNotPublic((await request.post('/api/polls/test/vote', { data: { options: [UUID] } })).status());
  });
});

test.describe('Admin API anket bez tokenu → 401', () => {
  const endpoints: Array<{ method: 'get' | 'post' | 'patch' | 'delete'; path: string }> = [
    { method: 'get', path: '/api/admin/polls' },
    { method: 'post', path: '/api/admin/polls' },
    { method: 'get', path: `/api/admin/polls/${UUID}` },
    { method: 'patch', path: `/api/admin/polls/${UUID}` },
    { method: 'delete', path: `/api/admin/polls/${UUID}` },
    { method: 'post', path: `/api/admin/polls/${UUID}/duplicate` },
    { method: 'post', path: `/api/admin/polls/${UUID}/calendar` },
  ];
  for (const { method, path } of endpoints) {
    test(`${method.toUpperCase()} ${path}`, async ({ request }) => {
      const res = await request[method](path, method === 'get' || method === 'delete' ? {} : { data: {} });
      expect(res.status()).toBe(401);
    });
  }
});

const opt = (id: string, position: number): PollOption => ({ id, label_cs: id, label_en: '', image_url: null, starts_at: null, ends_at: null, position });

test.describe('Ankety: logika', () => {
  test('otevřenost podle času', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    expect(isPollOpen({ status: 'open', opens_at: null, closes_at: null }, now)).toBe(true);
    expect(isPollOpen({ status: 'open', opens_at: '2026-12-16T00:00:00Z', closes_at: null }, now)).toBe(false);
    expect(isPollOpen({ status: 'open', opens_at: null, closes_at: '2026-12-15T11:00:00Z' }, now)).toBe(false);
    expect(isPollOpen({ status: 'draft', opens_at: null, closes_at: null }, now)).toBe(false);
  });

  test('viditelnost výsledků', () => {
    const open = { status: 'open' as const, closes_at: null };
    expect(canSeeResults({ ...open, results_visibility: 'after_vote' }, false)).toBe(false);
    expect(canSeeResults({ ...open, results_visibility: 'after_vote' }, true)).toBe(true);
    expect(canSeeResults({ ...open, results_visibility: 'after_close' }, true)).toBe(false);
    expect(canSeeResults({ status: 'closed', closes_at: null, results_visibility: 'after_close' }, false)).toBe(true);
    expect(canSeeResults({ status: 'closed', closes_at: null, results_visibility: 'hidden' }, true)).toBe(false);
  });

  test('vítěz, shoda a průměr stupnice', () => {
    const options = [opt('a', 0), opt('b', 1), opt('c', 2)];
    expect(pollWinner(options, { voters: 5, options: { a: 1, b: 3, c: 1 } })?.id).toBe('b');
    expect(pollWinner(options, { voters: 4, options: { a: 2, b: 2, c: 0 } })).toBeNull();
    expect(pollWinner(options, { voters: 0, options: {} })).toBeNull();
    expect(rankedResults({ kind: 'choice' }, options, { voters: 5, options: { a: 1, b: 3, c: 1 } })[0].option.id).toBe('b');
    const scale = [0, 1, 2, 3, 4].map((i) => opt(`s${i}`, i));
    expect(scaleAverage(scale, { voters: 2, options: { s0: 1, s4: 1 } })).toBe(3);
    expect(scaleOptions({ cs: ['a', 'b', 'c', 'd', 'e'], en: ['a', 'b', 'c', 'd', 'e'] })).toHaveLength(5);
  });

  test('SVG graf pro Stories je escapovaný', () => {
    const svg = buildPollChartSvg({ title: 'Film <script>', rows: [{ label: 'A & B', votes: 3, share: 0.75 }], footer: 'Pupen', votesLabel: 'hl.' });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('width="1080" height="1920"');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('A &amp; B');
  });
});
