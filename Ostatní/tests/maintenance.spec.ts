import { test, expect } from '@playwright/test';
import { maintenanceExempt, parseMaintenance, parseSandboxBanner, parsePublicSettings } from '../../lib/site-settings';
import { renderMaintenancePage } from '../../lib/maintenance-page';

/** ADM-017 režim údržby a ADM-055 sandbox banner: výchozí vypnuto, správa a přihlášení nikdy neblokované. */
test.describe('Režim údržby', () => {
  test('výchozí hodnoty jsou vypnuté (CUST-001)', () => {
    expect(parseMaintenance(undefined).enabled).toBe(false);
    expect(parseSandboxBanner(null).enabled).toBe(false);
    const s = parsePublicSettings([]);
    expect(s.maintenance.enabled).toBe(false);
    expect(s.sandbox_banner.enabled).toBe(false);
  });

  test('admin, přihlášení, health a cron se neblokují, veřejné stránky ano', () => {
    for (const p of ['/cs/admin', '/en/admin/check-in/x', '/cs/prihlaseni', '/api/admin/settings', '/api/health', '/api/cron/voting', '/auth/callback', '/_next/static/a.js', '/logo.png'])
      expect(maintenanceExempt(p), p).toBe(true);
    for (const p of ['/cs', '/cs/akce', '/api/contact', '/api/public/ip-request', '/cs/administrativa']) expect(maintenanceExempt(p), p).toBe(false);
  });

  test('stránka údržby escapuje vlastní zprávu a má výchozí text', () => {
    const html = renderMaintenancePage({ enabled: true, message_cs: '<script>x</script>\nDruhý řádek', message_en: '' }, 'cs');
    expect(html).not.toContain('<script>x');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<br>');
    expect(renderMaintenancePage({ enabled: true, message_cs: '', message_en: '' }, 'en')).toContain('temporarily unavailable');
  });

  test('API nastavení bez přihlášení → 401', async ({ request }) => {
    expect((await request.patch('/api/admin/settings', { data: { maintenance: { enabled: true, message_cs: '', message_en: '' } } })).status()).toBe(401);
  });
});
