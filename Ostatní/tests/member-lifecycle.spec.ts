import { expect, test } from '@playwright/test';

test('cron členského životního cyklu je zavřený bez tajemství', async ({ request }) => {
  expect((await request.post('/api/cron/member-lifecycle')).status()).toBe(401);
  expect((await request.post('/api/cron/member-lifecycle', { headers: { authorization: 'Bearer spatne' } })).status()).toBe(401);
});

test('správa životního cyklu účtu chce přihlášení', async ({ request }) => {
  const res = await request.post('/api/admin/members/00000000-0000-4000-8000-000000000000/lifecycle', { data: { action: 'archive' } });
  expect([401, 403]).toContain(res.status());
});

test('stav členského příspěvku chce přihlášení', async ({ request }) => {
  expect((await request.get('/api/members/fee')).status()).toBe(401);
});

test('stavová stránka a /api/status jsou veřejné', async ({ request }) => {
  expect((await request.get('/cs/stav')).status()).toBe(200);
  expect((await request.get('/en/stav')).status()).toBe(200);
  const api = await request.get('/api/status');
  expect([200, 503]).toContain(api.status());
  const body = await api.json();
  expect(body.services.map((s: { key: string }) => s.key)).toEqual(['web', 'api', 'database', 'mail', 'shop', 'wallet']);
});

test('zápisy ze schůzí: úkoly a správa chtějí přihlášení', async ({ request }) => {
  expect([401, 404]).toContain((await request.get('/api/admin/tools')).status());
  expect([401, 404]).toContain((await request.post('/api/admin/tools', { data: { action: 'save', table: 'meeting_tasks', row: {} } })).status());
});

test('Wallet: cron je zavřený a webová služba Apple bez certifikátu neexistuje', async ({ request }) => {
  expect((await request.post('/api/cron/wallet')).status()).toBe(401);
  const id = '00000000-0000-4000-8000-000000000000';
  const res = await request.get(`/api/wallet/apple/v1/passes/pass.org.pupen.wallet/member_${id}`);
  expect([401, 404]).toContain(res.status());
  expect((await request.post('/api/wallet/apple/v1/log', { data: {} })).status()).toBe(200);
});

test('zámky úprav: bez přihlášení 401', async ({ request }) => {
  const res = await request.post('/api/admin/locks', { data: { resource: 'news', id: '00000000-0000-4000-8000-000000000000', action: 'acquire' } });
  expect([401, 404]).toContain(res.status());
});
