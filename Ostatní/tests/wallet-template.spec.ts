import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { normalizeWalletConfig, safeWalletUrl, WALLET_DEFAULTS } from '../../lib/wallet-config';

test('šablona karty: výchozí hodnoty, barvy a odkazy se zvalidují', () => {
  expect(normalizeWalletConfig(null)).toEqual(WALLET_DEFAULTS);
  const c = normalizeWalletConfig({ bg: 'red', fg: '#111111', links: [{ title: 'A', url: 'javascript:alert(1)' }, { title: 'B', url: 'https://pupen.org' }], hero_enabled: true, hero_url: 'http://x.cz/a.png', contact_email: 'ne-email' });
  expect(c.bg).toBe(WALLET_DEFAULTS.bg);
  expect(c.fg).toBe('#111111');
  expect(c.links).toEqual([{ title: 'B', url: 'https://pupen.org/' }]);
  expect(c.hero_url).toBe('');
  expect(c.contact_email).toBe('');
  expect(safeWalletUrl('https://u:p@x.cz')).toBeNull();
});

test('admin Wallet API a veřejné obrázky', async ({ request }) => {
  expect((await request.get('/api/admin/wallet')).status()).toBe(401);
  expect((await request.post('/api/admin/wallet', { data: { action: 'sync' } })).status()).toBe(401);
  expect((await request.post('/api/admin/wallet/hero')).status()).toBe(401);
  const logo = await request.get('/wallet-logo.png');
  expect(logo.status()).toBe(200);
  expect(logo.headers()['content-type']).toContain('image/png');
});

test('.pkpass: platná struktura, SHA-1 manifest a webServiceURL', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pk-'));
  const key = path.join(dir, 'k.pem');
  const crt = path.join(dir, 'c.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-subj', '/CN=test', '-days', '1'], { stdio: 'ignore' });
  Object.assign(process.env, { APPLE_WALLET_PASS_TYPE_ID: 'pass.org.pupen.test', APPLE_WALLET_TEAM_ID: 'ABCDE12345', APPLE_WALLET_CERT_PATH: crt, APPLE_WALLET_KEY_PATH: key, APPLE_WALLET_WWDR_PATH: crt });
  const { buildMemberPkpass } = await import('../../lib/apple-wallet');
  const buf = await buildMemberPkpass(
    { userId: 'u', serial: 'member_00000000-0000-4000-8000-000000000000', name: 'Jan Novák', position: 'Tajemník', status: 'AKTIVNÍ – ZAPLACENO', barcode: 'https://pupen.org/cs/clen/overeni/x', number: 'P-ABCD1234', validUntil: '30. 9. 2027', tickets: 'Žádné platné vstupenky' },
    WALLET_DEFAULTS,
    { url: 'https://sandbox.pupen.org/api/wallet/apple', token: 'tok' },
  );
  expect(buf).not.toBeNull();
  const zip = path.join(dir, 'p.pkpass');
  writeFileSync(zip, buf as Buffer);
  const out = path.join(dir, 'x');
  execFileSync('unzip', ['-q', zip, '-d', out]);
  const read = (n: string) => execFileSync('cat', [path.join(out, n)]);
  const manifest = JSON.parse(read('manifest.json').toString()) as Record<string, string>;
  for (const name of ['pass.json', 'icon.png', 'icon@2x.png', 'logo.png']) expect(manifest[name], name).toBe(createHash('sha1').update(read(name)).digest('hex'));
  const pass = JSON.parse(read('pass.json').toString());
  expect(pass.webServiceURL).toBe('https://sandbox.pupen.org/api/wallet/apple');
  expect(pass.authenticationToken).toBe('tok');
  expect(pass.storeCard.auxiliaryFields.map((f: { key: string }) => f.key)).toEqual(['number', 'valid']);
  expect(pass.storeCard.secondaryFields.map((f: { value: string }) => f.value)).toEqual(['AKTIVNÍ – ZAPLACENO', 'Tajemník']);
  expect(execFileSync('ls', [out]).toString()).toContain('signature');
});

test('certifikát Apple Wallet: upozornění 30 dní předem', async () => {
  const { certState } = await import('../../lib/apple-wallet');
  expect(certState(120)).toBe('ok');
  expect(certState(30)).toBe('soon');
  expect(certState(0)).toBe('soon');
  expect(certState(-1)).toBe('expired');
});
