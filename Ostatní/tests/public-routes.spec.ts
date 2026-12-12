import { test, expect } from '@playwright/test';

/**
 * Smoke klíčových veřejných rout (CZ i EN). Bez živé DB smí stránka ukázat prázdný stav
 * nebo chybový boundary, ale nesmí spadnout na 5xx ani se zacyklit v přesměrování.
 */
const PUBLIC_PATHS = [
  '',
  '/akce',
  '/novinky',
  '/harmonogram',
  '/kontakt',
  '/o-nas',
  '/faq',
  '/status',
  '/menza',
  '/slevy',
  '/burza',
  '/ztraty-a-nalezy',
  '/doucovani',
  '/archiv',
  '/roadmap',
  '/changelog',
  '/merch',
  '/mapa',
];

for (const lang of ['cs', 'en'] as const) {
  test.describe(`Public routes (${lang})`, () => {
    for (const p of PUBLIC_PATHS) {
      test(`/${lang}${p} renders`, async ({ page }) => {
        const res = await page.goto(`/${lang}${p}`, { waitUntil: 'domcontentloaded' });
        expect(res, 'navigation response').not.toBeNull();
        expect(res!.status()).toBeLessThan(500);
        await expect(page.locator('body')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('lang', /cs|en/);
      });
    }
  });
}

test.describe('Public API smoke', () => {
  test('health endpoint answers with a known status', async ({ request }) => {
    const res = await request.get('/api/health');
    expect([200, 503]).toContain(res.status());
    const json = await res.json();
    expect(['ok', 'degraded', 'error']).toContain(json.status);
  });

  test('iCal feed is a calendar (or fails cleanly without DB)', async ({ request }) => {
    const res = await request.get('/api/events/ical?lang=cs');
    expect([200, 500]).toContain(res.status());
    if (res.status() === 200) {
      expect(res.headers()['content-type']).toContain('text/calendar');
      expect(await res.text()).toContain('BEGIN:VCALENDAR');
    }
  });

  test('push config endpoint reports availability', async ({ request }) => {
    const res = await request.get('/api/push/subscribe');
    expect(res.status()).toBe(200);
    const json = await res.json();
    expect(typeof json.enabled).toBe('boolean');
  });

  test('member and admin APIs require authentication', async ({ request }) => {
    for (const [method, url] of [
      ['get', '/api/member/leaderboard'],
      ['post', '/api/ai/draft'],
      ['post', '/api/push/subscribe'],
      ['get', '/api/admin/events/attendance'],
    ] as const) {
      const res = method === 'get' ? await request.get(url) : await request.post(url, { data: {} });
      expect([401, 403], `${method.toUpperCase()} ${url}`).toContain(res.status());
    }
  });

  test('cron endpoints reject requests without the secret', async ({ request }) => {
    for (const url of ['/api/cron/uptime', '/api/cron/shift-reminders']) {
      const res = await request.get(url);
      expect(res.status(), url).toBe(403);
    }
  });

  test('unknown page returns 404', async ({ page }) => {
    const res = await page.goto('/cs/tato-stranka-neexistuje-404', { waitUntil: 'domcontentloaded' });
    expect(res?.status()).toBe(404);
  });
});
