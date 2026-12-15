import { test, expect } from '@playwright/test';
import { countRegistrations, emailDomainAllowed, memberEarlyAccess, normalizeRules, refundDue, registrationWindow } from '../../lib/registrations';

/** EVT-004/006/018/019/040/041/055/060: čisté funkce pravidel registrace a veřejná API bez DB. */

test.describe('Pravidla registrace (čisté funkce)', () => {
  test('normalizeRules zahodí neplatné hodnoty', () => {
    expect(normalizeRules(null)).toEqual({});
    const r = normalizeRules({ early_access_hours: 0, max_guests: 9, email_domains: ['CZU.cz', 'x', 'czu.cz'], confirm_hours: 24, require_code: 'ano', refund: { full_hours: 48, partial_hours: 12 }, online: true });
    expect(r).toEqual({ email_domains: ['czu.cz'], confirm_hours: 24, refund: { full_hours: 48 }, online: true });
  });

  test('e-mailové domény včetně poddomén (EVT-055)', () => {
    expect(emailDomainAllowed('a@czu.cz', undefined)).toBe(true);
    expect(emailDomainAllowed('a@czu.cz', ['czu.cz'])).toBe(true);
    expect(emailDomainAllowed('a@fzp.czu.cz', ['czu.cz'])).toBe(true);
    expect(emailDomainAllowed('a@evilczu.cz', ['czu.cz'])).toBe(false);
    expect(emailDomainAllowed('a@gmail.com', ['czu.cz'])).toBe(false);
  });

  test('vratka podle storno pravidel (EVT-018)', () => {
    const start = '2026-12-20T18:00:00Z';
    const now = Date.parse('2026-12-18T18:00:00Z'); // 48 h předem
    expect(refundDue({}, 200, start, now)).toBe(200);
    expect(refundDue({ refund: { full_hours: 48 } }, 200, start, now)).toBe(200);
    expect(refundDue({ refund: { full_hours: 72, partial_hours: 24, partial_percent: 50 } }, 200, start, now)).toBe(100);
    expect(refundDue({ refund: { full_hours: 72, partial_hours: 49, partial_percent: 50 } }, 200, start, now)).toBe(0);
    expect(refundDue({}, 0, start, now)).toBe(0);
  });

  test('přednostní registrace členů (EVT-004)', () => {
    const event = { registration_opens_at: '2026-12-20T10:00:00Z', registration_rules: { early_access_hours: 2 } };
    expect(memberEarlyAccess(event, true, Date.parse('2026-12-20T08:30:00Z'))).toBe(true);
    expect(memberEarlyAccess(event, true, Date.parse('2026-12-20T07:30:00Z'))).toBe(false);
    expect(memberEarlyAccess(event, false, Date.parse('2026-12-20T08:30:00Z'))).toBe(false);
    const base = { registration_enabled: true, registration_opens_at: event.registration_opens_at, registration_closes_at: null, status: 'planned' as const, starts_at: '2026-12-30T10:00:00Z', ends_at: null };
    const t = Date.parse('2026-12-20T08:30:00Z');
    expect(registrationWindow(base, t)).toBe('not_yet');
    expect(registrationWindow(base, t, true)).toBe('open');
  });

  test('počty míst včetně doprovodu (EVT-040)', () => {
    const c = countRegistrations([
      { status: 'confirmed', checked_in_at: null, seats: 3 },
      { status: 'pending_payment', checked_in_at: null, seats: 2 },
      { status: 'waitlist', checked_in_at: null, seats: 4 },
      { status: 'cancelled', checked_in_at: null, seats: 1 },
    ]);
    expect(c.seats).toBe(5);
    expect(c.total).toBe(3);
  });
});

test.describe('Veřejné API vstupenky', () => {
  test('potvrzení místa: neplatný token → 404, bez JSON → 415', async ({ request }) => {
    expect((await request.post('/api/public/tickets/neplatny/confirm', { data: {} })).status()).toBe(404);
    const token = 'a'.repeat(40);
    const res = await request.post(`/api/public/tickets/${token}/confirm`, { headers: { 'content-type': 'text/plain' }, data: 'x' });
    expect([404, 415]).toContain(res.status());
  });

  test('admin API kódů bez přihlášení → 401', async ({ request }) => {
    const id = '00000000-0000-4000-8000-000000000000';
    expect((await request.get(`/api/admin/events/${id}/codes`)).status()).toBe(401);
    expect((await request.post(`/api/admin/events/${id}/codes`, { data: { kind: 'free' } })).status()).toBe(401);
    expect((await request.delete(`/api/admin/events/${id}/codes/${id}`)).status()).toBe(401);
  });
});
