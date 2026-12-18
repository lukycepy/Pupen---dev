import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { appleWalletEnabled, buildPkpass } from '../../lib/apple-wallet';

test('Apple Wallet: .pkpass je zip s podepsaným manifestem (jen kde jsou certifikáty)', async () => {
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const m = line.match(/^(APPLE_WALLET_[A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  test.skip(!appleWalletEnabled(), 'certifikáty Apple Wallet nejsou nastavené');
  const pkpass = await buildPkpass({ kind: 'member', serial: 'member_test', title: 'Jan Novák', subtitle: 'Členská kartička', barcode: 'https://pupen.org/cs/clen/overeni/x' });
  expect(pkpass).not.toBeNull();
  const zip = (pkpass as Buffer).toString('latin1');
  for (const name of ['pass.json', 'manifest.json', 'signature', 'icon.png', 'logo.png']) expect(zip, name).toContain(name);
  expect((pkpass as Buffer).subarray(0, 2).toString()).toBe('PK');
});

test('Apple Wallet: API bez přihlášení a s neplatným tokenem nic nevydá', async ({ request }) => {
  expect([401, 403, 404]).toContain((await request.get('/api/members/wallet/apple')).status());
  expect([404, 429]).toContain((await request.get('/api/public/tickets/neplatny/apple')).status());
});

test('logo pro Google Wallet je veřejné PNG bez přesměrování', async ({ request }) => {
  const res = await request.get('/wallet-logo.png', { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('image/png');
});
