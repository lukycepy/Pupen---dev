import { readFileSync } from 'node:fs';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { anonymizedGroups, bestSlots, retention, trackablePath, utmLabel } from '../../lib/analytics';
import { isPushEndpoint, vapidHeader } from '../../lib/push';

test('neměří se cesty s tokeny ani členská a správcovská sekce', () => {
  expect(trackablePath('/cs/akce/grilovacka?utm_source=ig')).toBe('/cs/akce/grilovacka');
  for (const p of ['/cs/admin', '/cs/clen/hlasovani', '/cs/vstupenka/abc', '/cs/eshop/objednavka/x', '/api/track', `/cs/x/${'a'.repeat(32)}`]) expect(trackablePath(p), p).toBeNull();
  expect(utmLabel('IG <script>')).toBe('igscript');
});

test('retence, nejlepší termíny a k-anonymita', () => {
  const r = (email: string, event_id: string) => ({ email, event_id, starts_at: '' });
  expect(retention([r('a', '1'), r('a', '2'), r('a', '2'), r('b', '1')])).toEqual([2, 1, 0]);
  expect(bestSlots([{ starts_at: '2026-12-14T17:00:00Z', attended: 10 }, { starts_at: '2026-12-07T17:00:00Z', attended: 20 }])).toEqual([{ day: 0, hour: 18, events: 2, average: 15 }]);
  expect(anonymizedGroups([1, 1, 1, 1, 1, 2, 2])).toEqual([{ label: '1', count: 5 }]);
});

test('VAPID hlavička a jen známé push služby', () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = privateKey.export({ format: 'jwk' });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')]).toString('base64url');
  expect(vapidHeader('https://fcm.googleapis.com/fcm/send/x', pub, jwk.d!)).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
  expect(isPushEndpoint('https://fcm.googleapis.com/x')).toBe(true);
  expect(isPushEndpoint('https://evil.example/fcm.googleapis.com')).toBe(false);
  expect(isPushEndpoint('http://fcm.googleapis.com/x')).toBe(false);
});

test('migrace 038 a skrytý modul', async ({ request }) => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/038_analytics.sql'), 'utf8');
  expect(sql).toContain("values ('analytics', 'hidden')");
  for (const url of ['/api/admin/analytics', '/api/admin/analytics/pdf']) expect([401, 404], url).toContain((await request.get(url)).status());
  for (const url of ['/api/admin/analytics', '/api/cron/analytics', '/api/push']) expect([401, 404], url).toContain((await request.post(url)).status());
  expect([404]).toContain((await request.post('/api/track', { data: { kind: 'view', path: '/cs' } })).status());
  expect((await request.get(`/cs/zdravi-spolku/${'0'.repeat(48)}`)).status()).toBe(404);
});

test('offline stránka a service worker', async ({ request }) => {
  // 404 jen dokud není nasazený nový build.
  expect([200, 404]).toContain((await request.get('/cs/aplikace')).status());
  const sw = readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
  expect(sw).toContain('/cs/aplikace');
  expect(sw).not.toContain('"/offline"');
});
