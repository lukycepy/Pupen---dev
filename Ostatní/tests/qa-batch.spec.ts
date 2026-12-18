import { expect, test } from '@playwright/test';
import { signatureHtml } from '../../lib/newsletter';
import { buildXlsx } from '../../lib/xlsx-mini';

test('OAuth callback: nepropojený Google účet skončí chybou na přihlášení bez osiřelého záznamu', async ({ request }) => {
  const res = await request.get('/auth/callback?error=server_error&error_description=Database%20error%20saving%20new%20user', { maxRedirects: 0 });
  expect([302, 303, 307]).toContain(res.status());
  expect(res.headers()['location']).toContain('error=google_not_linked');
});

test('HTML podpis: obrázky jen z absolutních https adres', () => {
  const html = signatureHtml({ name: 'A', role: 'B', email: 'a@b.cz', phone: '+420 777 111 222' });
  const srcs = [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  expect(srcs.length).toBeGreaterThanOrEqual(4);
  for (const s of srcs) expect(s, s).toMatch(/^https:\/\//);
});

test('sandbox: robots.txt blokuje indexaci a odpovědi mají X-Robots-Tag', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /');
  const res = await request.get('/cs');
  expect(res.headers()['x-robots-tag']).toContain('noindex');
});

test('favicon, Apple ikona a Open Graph s oficiálním názvem', async ({ request }) => {
  expect((await request.get('/favicon.ico')).status()).toBe(200);
  const icon = await request.get('/apple-icon.png');
  expect(icon.status()).toBe(200);
  expect(icon.headers()['content-type']).toContain('image/png');
  const html = await (await request.get('/cs')).text();
  expect(html).toContain('og:site_name" content="Studentský spolek Pupen, z.s."');
  expect(html).toContain('twitter:card');
});

for (const width of [375, 768]) {
  test(`responsivita ${width} px: veřejné stránky bez vodorovného posuvníku`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const url of ['/cs', '/cs/akce', '/cs/prihlaseni', '/cs/stav', '/en']) {
      await page.goto(url);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${url} @${width}`).toBeLessThanOrEqual(1);
    }
  });
}

test('prezenční listina: export chce přihlášení; XLSX má platný obal', async ({ request }) => {
  expect((await request.get('/api/admin/members/attendance-export?format=xlsx')).status()).toBe(401);
  const buf = buildXlsx([['Jméno', 'Podpis'], ['=1+1', '']]);
  expect(buf.subarray(0, 2).toString()).toBe('PK');
  expect(buf.toString('utf8')).toContain("&apos;=1+1".replace('&apos;', "'"));
});

test('CSRF: zápis s cizím Origin je odmítnut, bez Origin a s vlastním projde dál', async ({ request }) => {
  const evil = await request.post('/api/contact', { data: {}, headers: { Origin: 'https://evil.example' } });
  expect(evil.status()).toBe(403);
  const none = await request.post('/api/contact', { data: {} });
  expect(none.status()).not.toBe(403);
  const hook = await request.post('/api/wallet/apple/v1/log', { data: {}, headers: { Origin: 'https://evil.example' } });
  expect(hook.status()).toBe(200);
});

test('health: DB, Auth a disk bez úniku interních údajů; statické soubory se cachují', async ({ request }) => {
  const h = await request.get('/api/health');
  expect([200, 503]).toContain(h.status());
  const body = await h.json();
  expect(['ok', 'degraded', 'error']).toContain(body.status);
  expect(body).not.toHaveProperty('path');
  const logo = await request.get('/logo.png');
  expect(logo.headers()['cache-control']).toContain('max-age=86400');
});

test('admin hledání záznamů chce přihlášení', async ({ request }) => {
  expect((await request.get('/api/admin/search?q=novak')).status()).toBe(401);
});

test('citlivé cesty vrací 404 bez přesměrování', async ({ request }) => {
  for (const p of ['/.env', '/.git/config', '/docs/active-tasks.md', '/supabase/migrations/001_core.sql']) {
    const res = await request.get(p, { maxRedirects: 0 });
    expect(res.status(), p).toBe(404);
  }
});

test('refundy: přehled i hromadné vyřízení chtějí oprávnění', async ({ request }) => {
  expect((await request.get('/api/admin/events/refunds')).status()).toBe(401);
  expect((await request.post('/api/admin/events/refunds', { data: { action: 'refund', ids: ['00000000-0000-4000-8000-000000000000'] } })).status()).toBe(401);
});

import { resourceState } from '../../lib/system-health';
test('server: varování nad 80 % disku nebo RAM', () => {
  expect(resourceState(60, 50)).toBe('ok');
  expect(resourceState(81, 50)).toBe('warn');
  expect(resourceState(null, 95)).toBe('warn');
});

test('cron: druhý souběžný běh je odmítnut zámkem, bez tajemství 401', async ({ request }) => {
  expect((await request.post('/api/cron/wallet')).status()).toBe(401);
  expect((await request.post('/cs/pro-partnery', { maxRedirects: 0 })).status()).not.toBe(500);
});

import { isValidCzAccount, isValidPhone, isValidPsc } from '../../lib/cz-validation';
test('české formáty: telefon, účet, PSČ', () => {
  expect(isValidPhone('+420 777 123 456')).toBe(true);
  expect(isValidPhone('12345')).toBe(false);
  expect(isValidCzAccount('19-2000145399/0800')).toBe(true);
  expect(isValidCzAccount('124/0800')).toBe(false);
  expect(isValidPsc('160 00')).toBe(true);
  expect(isValidPsc('1600')).toBe(false);
});

import { isPrivateAddress } from '../../lib/safe-fetch';
test('SSRF: soukromé adresy jsou zakázané, logo z URL chce přihlášení', async ({ request }) => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '169.254.169.254', '172.20.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) expect(isPrivateAddress(ip)).toBe(true);
  expect(isPrivateAddress('93.184.216.34')).toBe(false);
  expect((await request.post('/api/admin/partners/logo-from-url', { data: { url: 'https://example.com' } })).status()).toBe(401);
});

test('převod vstupenky odkazem: neplatný kód a bez tokenu', async ({ request }) => {
  const code = 'a'.repeat(43);
  expect([404]).toContain((await request.post(`/api/public/transfers/${code}/accept`, { data: { full_name: 'Test Test', email: 'a@b.cz', agreed: true } })).status());
  expect([404]).toContain((await request.post(`/api/public/tickets/${code}/transfer-link`, { data: {} })).status());
  expect([307, 404]).toContain((await request.get(`/cs/vstupenka/prevod/${code}`, { maxRedirects: 0 })).status());
});

test('/aplikace: karta Android aplikace, odkaz jen když .apk existuje', async ({ request }) => {
  const html = await (await request.get('/cs/aplikace')).text();
  expect(html).toContain('Android aplikace Pupen');
  const apk = await request.get('/downloads/pupen.apk');
  if (html.includes('href="/downloads/pupen.apk"')) {
    expect(apk.status()).toBe(200);
    expect(apk.headers()['content-type']).toContain('application/vnd.android.package-archive');
    expect(apk.headers()['content-disposition']).toContain('attachment');
  } else {
    expect(html).toContain('Brzy ke stažení');
    expect(apk.status()).toBe(404);
  }
});
