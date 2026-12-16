import { generateKeyPairSync, createVerify } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { s3Config, signS3 } from '../../lib/s3';
import { walletLink } from '../../lib/wallet';
import { thumbUrl } from '../../app/components/content/Cover';

test('Google Wallet: bez nastavení nic, s klíčem platný podpis', () => {
  const env = { ...process.env };
  const pass = { kind: 'ticket' as const, id: 'ticket_1', title: 'Akce', subtitle: 'Vstupenka', barcode: 'abc' };
  delete process.env.GOOGLE_WALLET_ISSUER_ID;
  expect(walletLink(pass, 'https://example.org')).toBeNull();
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  Object.assign(process.env, { GOOGLE_WALLET_ISSUER_ID: '1', GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL: 'a@example.invalid', GOOGLE_WALLET_PRIVATE_KEY: privateKey });
  const [head, body, signature] = walletLink(pass, 'https://example.org')!.split('/save/')[1].split('.');
  expect(createVerify('RSA-SHA256').update(`${head}.${body}`).verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true);
  expect(JSON.parse(Buffer.from(body, 'base64url').toString()).payload.genericObjects[0].barcode.value).toBe('abc');
  process.env = env;
});

// Vzorový podpis z dokumentace AWS Signature V4 (GET objektu s hlavičkou range).
test('S3: podpis SigV4 odpovídá vzoru AWS a bez nastavení je vypnuto', () => {
  expect(s3Config({} as NodeJS.ProcessEnv)).toBeNull();
  const config = { endpoint: 'https://examplebucket.s3.amazonaws.com', bucket: '', region: 'us-east-1', accessKey: 'AKIAIOSFODNN7EXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
  const signed = signS3({ ...config, endpoint: 'https://examplebucket.s3.amazonaws.com' }, 'GET', 'test.txt', '', new Date('2013-05-24T00:00:00Z'), { range: 'bytes=0-9' });
  expect(signed.headers.Authorization).toContain('SignedHeaders=host;range;x-amz-content-sha256;x-amz-date');
  expect(signed.headers.Authorization).toContain('Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
});

test('miniatura jen u nově nahraných obrázků', () => {
  expect(thumbUrl('https://x/a/1.w.webp')).toBe('https://x/a/1.w.thumb.webp');
  expect(thumbUrl('https://x/a/1.jpg')).toBe('https://x/a/1.jpg');
  expect(thumbUrl(null)).toBeNull();
});

test('nové endpointy nejsou veřejné', async ({ request }) => {
  for (const url of ['/api/members/wallet', '/api/members/points', '/api/ai/wrapped']) expect([401, 404], url).toContain((await request.get(url)).status());
  for (const url of ['/api/members/points', '/api/ai/wrapped']) expect([401, 404], url).toContain((await request.post(url)).status());
});
