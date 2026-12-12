import { test, expect } from '@playwright/test';

/**
 * Vstupenky, šatna a tombola – kontrakty API, které nepotřebují živou DB
 * (CI běží s placeholder Supabase env): ochrana rout a validace vstupů.
 */
test.describe('Tickets API contracts', () => {
  test('ticket validation requires an admin token', async ({ request }) => {
    const res = await request.get('/api/admin/tickets/validate?token=abc');
    expect([401, 403]).toContain(res.status());
  });

  test('ticket check-in requires authentication', async ({ request }) => {
    const res = await request.post('/api/admin/tickets/check-in', { data: { eventId: '00000000-0000-0000-0000-000000000000', token: 'x' } });
    expect([400, 401, 403]).toContain(res.status());
  });

  test('raffle check rejects invalid input', async ({ request }) => {
    const res = await request.get('/api/events/raffle?event=not-a-uuid&ticket=12');
    expect(res.status()).toBe(400);
  });

  test('cloakroom issue rejects invalid event id', async ({ request }) => {
    const res = await request.post('/api/events/cloakroom', { data: { event: 'nope' } });
    expect(res.status()).toBe(400);
  });

  test('cloakroom lookup with malformed token is 404', async ({ request }) => {
    const res = await request.get('/api/events/cloakroom?token=short');
    expect(res.status()).toBe(404);
  });

  test('offline page is static and contains the saved tickets section', async ({ request }) => {
    const res = await request.get('/offline');
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('id="offline-tickets"');
    expect(html).toContain('pupen_offline_tickets_v1');
  });

  test('service worker is served', async ({ request }) => {
    const res = await request.get('/sw.js');
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain('addEventListener("push"');
  });
});
