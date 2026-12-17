import { test, expect } from '@playwright/test';

const { loadDotEnv } = require('../scripts/db/utils') as { loadDotEnv: () => void };
loadDotEnv();

test('nepřihlášený smí filtrovat akce podle deleted_at, tajný token nevidí', async ({ request }) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  test.skip(!url || !key, 'chybí Supabase');
  const headers = { apikey: key!, Authorization: `Bearer ${key}` };
  expect((await request.get(`${url}/rest/v1/events?select=id,title_cs&deleted_at=is.null&limit=1`, { headers })).status()).toBe(200);
  expect((await request.get(`${url}/rest/v1/events?select=private_token&limit=1`, { headers })).status()).toBe(401);
});
