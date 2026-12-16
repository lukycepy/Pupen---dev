import { test, expect } from '@playwright/test';
import { expectNotPublic } from './not-public';

/**
 * Modul 2: Veřejné stránky, Aktuality a jádro Akcí.
 * Běží i bez živé DB (CI s placeholder env): všechny moduly jsou ve výchozím stavu skryté (CUST-001),
 * takže veřejné stránky vrací 404, kontaktní API 404, admin API 401 bez tokenu a RSS je prázdné, ale platné.
 * Na nasazení se zapnutým modulem se test „skrytý modul“ přeskočí podle /api/site/modules.
 */

const MODULE_PAGES: Array<{ module: string; path: string }> = [
  { module: 'news', path: 'aktuality' },
  { module: 'news', path: 'aktuality/neexistujici-clanek' },
  { module: 'events', path: 'akce' },
  { module: 'events', path: 'akce/neexistujici-akce' },
  { module: 'documents', path: 'dokumenty' },
  { module: 'faq', path: 'faq' },
  { module: 'contact', path: 'kontakt' },
  { module: 'clubroom', path: 'klubovna' },
  { module: 'links', path: 'links' },
  { module: 'about', path: 'o-spolku' },
];

test.describe('Skryté moduly vrací 404', () => {
  for (const { module, path } of MODULE_PAGES) {
    test(`/cs/${path} (${module})`, async ({ page, request }) => {
      const visible = (await (await request.get('/api/site/modules')).json()) as { modules: string[] };
      test.skip(visible.modules.includes(module), `modul ${module} je na tomto prostředí zapnutý`);
      const res = await page.goto(`/cs/${path}`, { waitUntil: 'domcontentloaded' });
      expectNotPublic(res?.status(), page.url(), path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    });
  }

  test('kontaktní formulář API je u skrytého modulu 404', async ({ request }) => {
    const visible = (await (await request.get('/api/site/modules')).json()) as { modules: string[] };
    test.skip(visible.modules.includes('contact'), 'modul kontakt je zapnutý');
    const res = await request.post('/api/contact', {
      data: { topic: 'general', name: 'Test', email: 'test@example.com', message: 'Zkušební zpráva z testu.', privacy_ack: true, lang: 'cs' },
    });
    expectNotPublic(res.status(), undefined, 'contact');
  });

  test('.ics neexistující akce vrací 404', async ({ request }) => {
    const res = await request.get('/api/events/neexistujici-akce/ics');
    expectNotPublic(res.status(), undefined, 'contact');
  });
});

test.describe('Veřejné API Modulu 2', () => {
  test('/api/site/modules vrací seznam bez cache', async ({ request }) => {
    const res = await request.get('/api/site/modules');
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toContain('no-store');
    const body = (await res.json()) as { modules: unknown };
    expect(Array.isArray(body.modules)).toBe(true);
  });

  for (const lang of ['cs', 'en'] as const) {
    test(`/feed.xml?lang=${lang} je platné RSS`, async ({ request }) => {
      const res = await request.get(`/feed.xml?lang=${lang}`);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain('xml');
      const text = await res.text();
      expect(text).toContain('<rss version="2.0"');
      expect(text).toContain(`<language>${lang}</language>`);
    });
  }

  test('homepage se vykreslí i bez zapnutých modulů', async ({ page }) => {
    const res = await page.goto('/cs', { waitUntil: 'domcontentloaded' });
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('neexistující stránka má vlastní 404', async ({ page }) => {
    const res = await page.goto('/cs/tahle-stranka-neexistuje', { waitUntil: 'domcontentloaded' });
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('link', { name: /hlavní stránku/i }).first()).toBeVisible();
  });
});

test.describe('Admin API Modulu 2 bez přihlášení vrací 401', () => {
  const ID = '00000000-0000-0000-0000-000000000000';
  const endpoints: Array<{ method: 'get' | 'post' | 'patch' | 'delete'; url: string }> = [
    { method: 'get', url: '/api/admin/news' },
    { method: 'post', url: '/api/admin/news' },
    { method: 'patch', url: `/api/admin/news/${ID}` },
    { method: 'delete', url: `/api/admin/news/${ID}` },
    { method: 'get', url: '/api/admin/events' },
    { method: 'post', url: '/api/admin/events' },
    { method: 'get', url: `/api/admin/events/${ID}` },
    { method: 'patch', url: `/api/admin/events/${ID}` },
    { method: 'post', url: `/api/admin/events/${ID}/duplicate` },
    { method: 'post', url: `/api/admin/events/${ID}/checklist` },
    { method: 'post', url: `/api/admin/events/${ID}/shifts` },
    { method: 'get', url: '/api/admin/content/documents' },
    { method: 'post', url: '/api/admin/content/documents' },
    { method: 'get', url: '/api/admin/content/faq' },
    { method: 'post', url: '/api/admin/content/faq' },
    { method: 'get', url: '/api/admin/content/messages' },
    { method: 'patch', url: `/api/admin/content/messages/${ID}` },
    { method: 'get', url: '/api/admin/content/pages' },
    { method: 'patch', url: '/api/admin/content/pages' },
    { method: 'post', url: '/api/admin/uploads?module=news' },
  ];
  for (const { method, url } of endpoints) {
    test(`${method.toUpperCase()} ${url}`, async ({ request }) => {
      const res = await request[method](url, method === 'get' || method === 'delete' ? undefined : { data: {} });
      expect(res.status()).toBe(401);
    });
  }

  test('cron content-retention bez tajemství vrací 401', async ({ request }) => {
    const res = await request.post('/api/cron/content-retention');
    expect(res.status()).toBe(401);
  });
});
