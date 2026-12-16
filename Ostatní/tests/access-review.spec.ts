import { test, expect } from '@playwright/test';
import { accessReviewDue, daysSince, isStaleAccess, parseAccessReview } from '../../lib/access-review';

/** SEC-038: semestrální revize oprávnění. */
test.describe('Revize oprávnění', () => {
  const now = Date.parse('2026-12-16T10:00:00Z');
  test('splatnost po půl roce nebo bez revize', () => {
    expect(accessReviewDue(null, now)).toBe(true);
    expect(accessReviewDue('2026-09-01T00:00:00Z', now)).toBe(false);
    expect(accessReviewDue('2026-06-01T00:00:00Z', now)).toBe(true);
  });
  test('parsování záznamu a dny od přihlášení', () => {
    expect(parseAccessReview(null)).toEqual({ at: null, by: null, reviewed: 0 });
    expect(parseAccessReview({ at: 'nesmysl', reviewed: 3 }).at).toBeNull();
    expect(daysSince('2026-12-06T10:00:00Z', now)).toBe(10);
    expect(daysSince(null, now)).toBeNull();
  });
  test('účet ke zvážení: neaktivní, nikdy nepřihlášený nebo starý', () => {
    expect(isStaleAccess(5, true)).toBe(false);
    expect(isStaleAccess(120, true)).toBe(true);
    expect(isStaleAccess(null, true)).toBe(true);
    expect(isStaleAccess(1, false)).toBe(true);
  });
  test('API bez přihlášení → 401', async ({ request }) => {
    expect((await request.get('/api/admin/access-review')).status()).toBe(401);
    expect((await request.post('/api/admin/access-review', { data: {} })).status()).toBe(401);
  });
});
