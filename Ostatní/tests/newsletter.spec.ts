import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { abWinner, blockLinks, renderHtml, signatureHtml, telHref, utmUrl, type Block } from '../../lib/newsletter';
import { hardBounces } from '../../lib/newsletter-server';
import { expectNotPublic } from './not-public';

const blocks: Block[] = [
  { type: 'heading', text: '<script>x</script>', url: '' },
  { type: 'button', text: 'Více', url: 'https://pupen.org/a' },
  { type: 'button', text: 'zlé', url: 'javascript:alert(1)' },
];

test('vykreslení escapuje text a pustí jen http odkazy', () => {
  const html = renderHtml(blocks, { link: () => 'https://track' });
  expect(html).not.toContain('<script>');
  expect(html).not.toContain('javascript:');
  expect(html).toContain('https://track');
  expect(blockLinks(blocks)).toEqual(['https://pupen.org/a']);
  expect(signatureHtml({ name: '<b>', role: '', email: 'a@b.cz', phone: '' })).toContain('&lt;b&gt;');
  const sigHtml = signatureHtml({ name: 'Jan Novák', role: 'Tajemník spolku', email: 'jan@pupen.org', phone: '+420 777 111 222' });
  for (const part of ['Studentský spolek Pupen, z.s.', 'TAJEMNÍK SPOLKU', 'T:', 'href="tel:+420777111222"', 'E:', 'A:', 'Kamýcká 129, 165 00 Praha - Suchdol', 'www.pupen.org', 'PŘIDEJ SE K NÁM DO PUPENU! →', 'facebook.png', 'instagram.png', 'threads.png']) expect(sigHtml, part).toContain(part);
  expect(sigHtml).not.toContain('z. s.');
  expect(signatureHtml({ name: 'A', role: '', email: 'a@b.cz', phone: '  ' })).not.toContain('T:');
  expect(telHref('(+420) 777-111.222')).toBe('+420777111222');
});

test('UTM, A/B vítěz a nedoručenky', () => {
  expect(utmUrl('https://pupen.org/x?a=1', 'ig', 'social', 'jaro')).toBe('https://pupen.org/x?a=1&utm_source=ig&utm_medium=social&utm_campaign=jaro');
  expect(utmUrl('nesmysl', 'ig', '', '')).toBe('');
  expect(abWinner([{ variant: 'a', opened_at: null }, { variant: 'b', opened_at: 'x' }])).toBe('b');
  expect(abWinner([])).toBe('a');
  expect(hardBounces('Final-Recipient: rfc822; Kdo@Example.org\nStatus: 5.1.1')).toEqual(['kdo@example.org']);
  expect(hardBounces('Final-Recipient: rfc822; kdo@example.org\nStatus: 4.2.2')).toEqual([]);
});

test('migrace 037: skrytý modul a fronta jen pro server', () => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/037_comms.sql'), 'utf8');
  expect(sql).toContain("values ('newsletter', 'hidden')");
  expect(sql).toContain('grant execute on function public.nl_claim_batch(integer) to service_role');
});

test('skrytý newsletter není veřejný a správa vyžaduje přihlášení', async ({ page, request }) => {
  const res = await page.goto('/cs/newsletter');
  expectNotPublic(res?.status(), page.url(), '/cs/newsletter');
  for (const url of ['/api/admin/pr', '/api/admin/pr/mail', '/api/admin/pr/monitor', '/api/admin/pr/graphic', '/api/members/notices']) expect([401, 404], url).toContain((await request.get(url)).status());
  for (const url of ['/api/admin/pr', '/api/admin/pr/mail', '/api/cron/newsletter']) expect([401, 404], url).toContain((await request.post(url)).status());
  // 429 = vyčerpaný limit (5/h na IP) po opakovaných bězích proti témuž serveru; i to je odmítnutí.
  expect([404, 400, 429]).toContain((await request.post('/api/newsletter/subscribe', { data: {} })).status());
  expect((await request.post('/api/newsletter/confirm?token=x')).status()).toBe(404);
});
