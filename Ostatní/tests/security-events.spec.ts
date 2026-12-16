import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { LOGIN_ALERT_COOLDOWN_MS, LOGIN_ALERT_THRESHOLD, shouldAlert } from '../../lib/security-events';
import { maintenanceExempt, readonlyExempt } from '../../lib/site-settings';

/** SEC-028 / AUT-039: bezpečnostní události a upozornění. */
test.describe('Upozornění při opakovaných neúspěšných přihlášeních', () => {
  const now = Date.parse('2026-12-16T12:00:00Z');
  test('práh a cooldown', () => {
    expect(shouldAlert(LOGIN_ALERT_THRESHOLD - 1, null, now)).toBe(false);
    expect(shouldAlert(LOGIN_ALERT_THRESHOLD, null, now)).toBe(true);
    expect(shouldAlert(50, new Date(now - 60_000).toISOString(), now)).toBe(false);
    expect(shouldAlert(50, new Date(now - LOGIN_ALERT_COOLDOWN_MS).toISOString(), now)).toBe(true);
  });
  test('přihlašovací API zůstává dostupné i v údržbě a režimu jen pro čtení', () => {
    expect(maintenanceExempt('/api/auth/username-login')).toBe(true);
    expect(readonlyExempt('/api/auth/login-failed')).toBe(true);
  });
  test('migrace: bez politik, RLS zapnuté, jen otisky', () => {
    const sql = readFileSync('supabase/migrations/026_security_events.sql', 'utf8');
    expect(sql).toContain('enable row level security');
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).not.toMatch(/\bemail\b|\bip\s+(inet|text)/i);
  });
  test('hlášení bez těla → 400 nebo 404 před nasazením, přehled bez tokenu → 401', async ({ request }) => {
    expect([400, 404]).toContain((await request.post('/api/auth/login-failed', { data: {} })).status());
    expect([401, 404]).toContain((await request.get('/api/admin/security-events')).status());
  });
});
