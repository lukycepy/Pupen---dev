import { test, expect } from '@playwright/test';
import { describeUserAgent } from '../../lib/user-agent';
import { readFileSync } from 'node:fs';

/** ADM-036: přehled přihlášených zařízení. */
test.describe('Přihlášená zařízení', () => {
  test('rozpoznání prohlížeče a systému', () => {
    expect(describeUserAgent('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537 Edg/120')).toEqual({ browser: 'Edge', os: 'Windows' });
    expect(describeUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17) Safari/604')).toEqual({ browser: 'Safari', os: 'iOS' });
    expect(describeUserAgent(null)).toEqual({ browser: '', os: '' });
  });

  test('migrace omezuje funkce na přihlášené a vlastní sessions', () => {
    const sql = readFileSync('supabase/migrations/024_my_auth_sessions.sql', 'utf8');
    expect(sql).toContain('where s.user_id = auth.uid()');
    expect(sql).toContain('revoke all on function public.my_auth_sessions() from public, anon');
    expect(sql).toContain('grant execute on function public.revoke_my_auth_session(uuid) to authenticated');
    expect(sql).not.toMatch(/^\s*(begin|commit)\s*;/im);
  });
});
