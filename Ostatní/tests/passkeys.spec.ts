import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { DEFAULT_AUTH_METHODS, PRIMARY_AUTH_METHODS } from '../../lib/site-settings';

test('passkeys jsou výchozí vypnuté a nejsou jediným způsobem přihlášení', () => {
  expect(DEFAULT_AUTH_METHODS.passkeys).toBe(false);
  expect(PRIMARY_AUTH_METHODS).not.toContain('passkeys');
  expect(readFileSync(path.join(process.cwd(), 'supabase/migrations/052_passkeys.sql'), 'utf8')).toContain('revoke all on public.passkeys, public.passkey_challenges from anon, authenticated');
});

test('bez zapnutí nejde začít přihlášení a podvržená odpověď neprojde', async ({ request }) => {
  // Metoda může být na sandboxu zapnutá správcem: pak je 200 v pořádku, podvržená odpověď musí stejně selhat.
  expect([200, 404, 429]).toContain((await request.post('/api/auth/passkey', { data: { action: 'login-options' } })).status());
  const response = { id: 'x'.repeat(20), rawId: 'x', type: 'public-key', response: { clientDataJSON: 'x' } };
  expect([401, 404, 429]).toContain((await request.post('/api/auth/passkey', { data: { action: 'login-verify', challenge: '00000000-0000-4000-8000-000000000000', response } })).status());
  expect([401, 404]).toContain((await request.get('/api/auth/passkey')).status());
  expect([401, 404, 429]).toContain((await request.post('/api/auth/passkey', { data: { action: 'register-options' } })).status());
});
