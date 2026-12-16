import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { toXml } from '../../lib/packeta';
import { stripeConfigured, verifyStripeSignature } from '../../lib/payments';

test('podpis webhooku: správný projde, upravené tělo, cizí klíč a starý čas ne (SEC-051)', () => {
  const body = '{"type":"checkout.session.completed"}';
  const now = 1_800_000_000_000;
  const t = now / 1000;
  const header = `t=${t},v1=${createHmac('sha256', 'whsec').update(`${t}.${body}`).digest('hex')}`;
  expect(verifyStripeSignature(body, header, 'whsec', now)).toBe(true);
  expect(verifyStripeSignature(`${body} `, header, 'whsec', now)).toBe(false);
  expect(verifyStripeSignature(body, header, 'jiny', now)).toBe(false);
  expect(verifyStripeSignature(body, header, 'whsec', now + 600_000)).toBe(false);
  expect(verifyStripeSignature(body, null, 'whsec', now)).toBe(false);
});

test('bez klíčů je brána vypnutá a XML pro Zásilkovnu se escapuje', () => {
  expect(stripeConfigured()).toBe(false);
  expect(toXml('a', { b: { c: '<x>&' } })).toBe('<a><b><c>&#60;x&#62;&#38;</c></b></a>');
});

test('veřejné API nepřijme platbu ani falešný webhook, správa chce přihlášení', async ({ request }) => {
  expect([404, 409]).toContain((await request.post('/api/payments/checkout', { data: { kind: 'order', token: 'a'.repeat(64), lang: 'cs' } })).status());
  expect([400, 404]).toContain((await request.post('/api/payments/webhook', { data: {}, headers: { 'stripe-signature': 't=1,v1=00' } })).status());
  expect((await request.post(`/api/shop/orders/${'a'.repeat(64)}/delivery`, { data: { point_id: '1', point_name: 'Test' } })).status()).toBe(404);
  expect([401, 404]).toContain((await request.get('/api/admin/payments')).status());
});
