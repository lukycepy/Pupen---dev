import { test, expect } from '@playwright/test';
import { expectNotPublic } from './not-public';
import fs from 'node:fs';
import path from 'node:path';
import { choiceIds, computeResult, majorityQuorum, projectionIsLive, type VotingQuestion } from '../../lib/voting';

/**
 * Modul 4: Členský portál a spolkové hlasování.
 * Běží i bez živé DB (CI s placeholder env): moduly members a voting jsou výchozí skryté (CUST-001),
 * takže stránky vrací 404, uživatelské API 401 bez tokenu a admin API 401 bez tokenu.
 */

const UUID = '00000000-0000-0000-0000-000000000000';
const TOKEN = 'a'.repeat(64);

async function visibleModules(request: import('@playwright/test').APIRequestContext) {
  const body = (await (await request.get('/api/site/modules')).json()) as { modules: string[] };
  return new Set(body.modules);
}

test.describe('Skryté moduly members / voting', () => {
  test('/cs/clen vrací 404', async ({ page, request }) => {
    test.skip((await visibleModules(request)).has('members'), 'modul members je zapnutý');
    const res = await page.goto('/cs/clen', { waitUntil: 'domcontentloaded' });
    expectNotPublic(res?.status(), page.url());
  });

  test('/en/clen/hlasovani vrací 404', async ({ page, request }) => {
    test.skip((await visibleModules(request)).has('voting'), 'modul voting je zapnutý');
    const res = await page.goto('/en/clen/hlasovani', { waitUntil: 'domcontentloaded' });
    expectNotPublic(res?.status(), page.url());
  });

  test('Navbar neobsahuje odkaz na členskou sekci', async ({ page, request }) => {
    test.skip((await visibleModules(request)).has('members'), 'modul members je zapnutý');
    await page.goto('/cs', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('a[href="/cs/clen"]')).toHaveCount(0);
  });
});

test.describe('Neplatné tokeny bez přihlášení', () => {
  test('projekce s neplatným tokenem vrací 404', async ({ page }) => {
    const res = await page.goto(`/cs/hlasovani/projekce/${TOKEN}`, { waitUntil: 'domcontentloaded' });
    expect(res?.status()).toBe(404);
  });

  test('API projekce s neplatným tokenem vrací 404 a noindex', async ({ request }) => {
    const res = await request.get(`/api/public/voting/projection/${TOKEN}`);
    expect(res.status()).toBe(404);
    expect(res.headers()['x-robots-tag']).toContain('noindex');
  });

  test('ověření členského průkazu s neplatným tokenem vrací 404', async ({ page }) => {
    const res = await page.goto(`/cs/clen/overeni/${TOKEN}`, { waitUntil: 'domcontentloaded' });
    expect(res?.status()).toBe(404);
  });
});

test.describe('API Modulu 4 bez tokenu → 401', () => {
  const endpoints: Array<{ method: 'get' | 'post' | 'patch' | 'delete'; path: string }> = [
    { method: 'get', path: '/api/voting/current' },
    { method: 'post', path: '/api/voting/vote' },
    { method: 'patch', path: '/api/members/profile' },
    { method: 'get', path: `/api/members/documents/${UUID}/download` },
    { method: 'patch', path: `/api/admin/members/${UUID}` },
    { method: 'get', path: '/api/admin/members/documents' },
    { method: 'post', path: '/api/admin/members/documents' },
    { method: 'patch', path: `/api/admin/members/documents/${UUID}` },
    { method: 'delete', path: `/api/admin/members/documents/${UUID}` },
    { method: 'get', path: '/api/admin/voting/sessions' },
    { method: 'post', path: '/api/admin/voting/sessions' },
    { method: 'get', path: `/api/admin/voting/sessions/${UUID}` },
    { method: 'patch', path: `/api/admin/voting/sessions/${UUID}` },
    { method: 'delete', path: `/api/admin/voting/sessions/${UUID}` },
    { method: 'post', path: `/api/admin/voting/sessions/${UUID}/token` },
    { method: 'post', path: `/api/admin/voting/sessions/${UUID}/control` },
    { method: 'post', path: `/api/admin/voting/sessions/${UUID}/questions` },
    { method: 'get', path: `/api/admin/voting/sessions/${UUID}/export` },
    { method: 'patch', path: `/api/admin/voting/questions/${UUID}` },
    { method: 'delete', path: `/api/admin/voting/questions/${UUID}` },
    { method: 'post', path: `/api/admin/voting/questions/${UUID}/annul` },
    { method: 'post', path: `/api/admin/voting/questions/${UUID}/revote` },
    { method: 'post', path: `/api/admin/voting/proposals/${UUID}` },
    { method: 'get', path: '/api/voting/proposals' },
    { method: 'post', path: '/api/voting/proposals' },
    { method: 'get', path: '/api/admin/ip-requests' },
    { method: 'post', path: `/api/admin/ip-requests/${UUID}` },
  ];
  for (const { method, path: url } of endpoints) {
    test(`${method.toUpperCase()} ${url}`, async ({ request }) => {
      const res = await request[method](url, method === 'get' || method === 'delete' ? undefined : { data: {} });
      expect(res.status()).toBe(401);
    });
  }

  test('neplatný Bearer token → 401', async ({ request }) => {
    const res = await request.get('/api/admin/voting/sessions', { headers: { Authorization: 'Bearer neplatny' } });
    expect(res.status()).toBe(401);
  });
});

test.describe('Výpočet výsledků hlasování', () => {
  const yesNo = { question_type: 'yes_no_abstain', options: [] } as Pick<VotingQuestion, 'question_type' | 'options'>;
  const single = {
    question_type: 'single_choice',
    options: [
      { id: 'aaaa1', label_cs: 'A', label_en: 'A' },
      { id: 'bbbb2', label_cs: 'B', label_en: 'B' },
    ],
  } as Pick<VotingQuestion, 'question_type' | 'options'>;

  test('nadpoloviční většina odevzdaných hlasů = schváleno', () => {
    expect(computeResult(yesNo, { participants: 5, ballots: 5, counts: { yes: 3, no: 1, abstain: 1 } }, 0).verdict).toBe('approved');
    expect(computeResult(yesNo, { participants: 4, ballots: 4, counts: { yes: 2, no: 1, abstain: 1 } }, 0).verdict).toBe('rejected');
  });

  test('nesplněné kvórum = neusnášeníschopné', () => {
    expect(computeResult(yesNo, { participants: 2, ballots: 2, counts: { yes: 2 } }, 3).verdict).toBe('inquorate');
  });

  test('výběr z možností: vítěz a nerozhodně', () => {
    expect(computeResult(single, { participants: 3, ballots: 3, counts: { aaaa1: 2, bbbb2: 1 } }, 0)).toMatchObject({ verdict: 'decided', winners: ['aaaa1'] });
    expect(computeResult(single, { participants: 2, ballots: 2, counts: { aaaa1: 1, bbbb2: 1 } }, 0).verdict).toBe('tie');
    expect(choiceIds(single)).toEqual(['aaaa1', 'bbbb2', 'abstain']);
  });

  test('kvórum a platnost odkazu projekce', () => {
    expect(majorityQuorum(20)).toBe(11);
    expect(majorityQuorum(0)).toBe(0);
    expect(projectionIsLive({ status: 'active', closed_at: null })).toBe(true);
    expect(projectionIsLive({ status: 'archived', closed_at: null })).toBe(false);
    expect(projectionIsLive({ status: 'closed', closed_at: new Date(Date.now() - 25 * 3600_000).toISOString() })).toBe(false);
  });
});

test('Migrace 007: moduly hidden, opt-in výchozí false, RLS na všech tabulkách', () => {
  const sql = fs.readFileSync(path.resolve(__dirname, '..', '..', 'supabase', 'migrations', '007_members_voting.sql'), 'utf8');
  expect(sql).toMatch(/\('members', 'hidden'\)/);
  expect(sql).toMatch(/\('voting', 'hidden'\)/);
  for (const col of ['directory_visible', 'directory_share_email', 'directory_share_phone']) {
    expect(sql).toMatch(new RegExp(`${col} boolean not null default false`));
  }
  for (const table of ['member_documents', 'voting_sessions', 'voting_questions', 'voting_participation', 'voting_ballots']) {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
  }
  expect(sql).not.toMatch(/^\s*(begin|commit)\s*;/im);
});
