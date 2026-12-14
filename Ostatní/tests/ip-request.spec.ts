import { test, expect } from '@playwright/test';
import net from 'node:net';
import { simpleParser } from 'mailparser';
import { NextRequest } from 'next/server';
import { DEFAULT_BLOCK_PAGE, renderBlockPage } from '../../lib/block-page';
import { POST } from '../../app/api/public/ip-request/route';
import { proxy } from '../../proxy';

/**
 * Žádost o přidání IP ze stránky 403. Supabase i SMTP jsou falešné, nic neodchází ven.
 */

test.describe.configure({ mode: 'serial' });

let allow = false;
let sender: string | undefined;
const mails: string[] = [];
const audit: string[] = [];
const realFetch = globalThis.fetch;
const realNow = Date.now;
const realEnv = { ...process.env };
let timeShift = 0;
let smtp: net.Server;

test.beforeAll(async () => {
  smtp = net.createServer((socket) => {
    let data: string | null = null;
    let buffer = '';
    socket.write('220 test\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        if (data !== null) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          mails.push(buffer.slice(0, end));
          buffer = buffer.slice(end + 5);
          data = null;
          socket.write('250 ok\r\n');
          continue;
        }
        const eol = buffer.indexOf('\r\n');
        if (eol < 0) return;
        const command = buffer.slice(0, eol).toUpperCase();
        buffer = buffer.slice(eol + 2);
        if (command.startsWith('MAIL FROM:<NEZNAMY@')) socket.write('550 sender unknown\r\n');
        else if (command.startsWith('DATA')) {
          data = '';
          socket.write('354 go\r\n');
        } else if (command.startsWith('QUIT')) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise<void>((done) => smtp.listen(0, '127.0.0.1', done));

  Object.assign(process.env, {
    PUPEN_SANDBOX: '1',
    NEXT_PUBLIC_SUPABASE_URL: 'https://db.test',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
    NEXT_PUBLIC_SITE_URL: 'https://sandbox.example',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String((smtp.address() as net.AddressInfo).port),
    SMTP_SECURE: 'false',
    SMTP_USER: '',
    EMAIL_FROM: 'system@example.org',
  });
  Date.now = () => realNow() + timeShift;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('check_sandbox_ip')) return Response.json(false);
    if (url.includes('admin_audit_logs')) {
      audit.push(String(init?.body));
      return new Response(null, { status: 201 });
    }
    // Konfigurace se čte service role klíčem, ne anon.
    expect(new Headers(init?.headers).get('apikey')).toBe('service');
    return Response.json([{ value: { allow_ip_request: allow, request_recipient_email: 'spravce@example.org', request_from_email: sender } }]);
  }) as typeof fetch;
});

test.afterAll(async () => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
  for (const key of Object.keys(process.env)) if (!(key in realEnv)) delete process.env[key];
  Object.assign(process.env, realEnv);
  await new Promise((done) => smtp.close(done));
});

const valid = { requester_name: 'Jana\nIP adresa: 9.9.9.9', requester_contact: 'jana@example.org', reason: '<b>testuji</b>', lang: 'cs' };
const send = (body: unknown, ip = '198.51.100.20', type = 'application/json') =>
  POST(new Request('http://localhost/api/public/ip-request', { method: 'POST', headers: { 'content-type': type, 'x-forwarded-for': ip }, body: JSON.stringify(body) }));
const throughProxy = (method: string) =>
  proxy(new NextRequest('http://localhost/api/public/ip-request', { method, headers: { 'x-forwarded-for': '198.51.100.20' } }));

test('formulář je výchozí vypnutý a adresy se do HTML nedostanou', () => {
  const off = renderBlockPage({ settings: DEFAULT_BLOCK_PAGE, lang: 'cs', clientIp: '198.51.100.20' });
  expect(off).not.toContain('ip-request');
  for (const [lang, label] of [['cs', 'Požádat o povolení přístupu pro tuto IP'], ['en', 'Request access for this IP address']] as const) {
    const on = renderBlockPage({ settings: { ...DEFAULT_BLOCK_PAGE, allow_ip_request: true }, lang, clientIp: '198.51.100.20' });
    expect(on).toContain(label);
    expect(on).toContain('value="198.51.100.20" readonly');
    expect(on).not.toContain('@pupen.org');
    expect(on).toContain('<details id="ip-request-box" hidden>'); // na stránce ho odkryje až skript
    const preview = renderBlockPage({ settings: { ...DEFAULT_BLOCK_PAGE, allow_ip_request: true }, lang, clientIp: '198.51.100.20', preview: true });
    expect(preview).toContain('<details id="ip-request-box" open>');
  }
});

test('vypnuto: proxy i endpoint vrací 403', async () => {
  expect((await throughProxy('POST')).status).toBe(403);
  expect((await send(valid)).status).toBe(403);
  expect(mails).toHaveLength(0);
});

test('zapnuto: proxy pustí ze zablokované IP jen POST', async () => {
  allow = true;
  timeShift += 60_000; // obejde 30s cache proxy
  expect((await throughProxy('POST')).headers.get('x-middleware-next')).toBe('1');
  expect((await throughProxy('GET')).status).toBe(403);
});

test('honeypot, validace a typ obsahu nic neodešlou', async () => {
  expect((await send({ ...valid, pupen_hp: 'spam' })).status).toBe(200);
  expect((await send({ ...valid, requester_name: 'J' })).status).toBe(400);
  expect((await send({ ...valid, reason: 'x'.repeat(501) })).status).toBe(400);
  expect((await send(valid, '198.51.100.20', 'text/plain')).status).toBe(415);
  expect(mails).toHaveLength(0);
});

test('odešle e-mail, zaloguje bez osobních údajů a po dvou žádostech vrátí 429', async () => {
  expect((await send(valid)).status).toBe(200);
  expect((await send(valid)).status).toBe(200);
  const limited = await send(valid);
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(3500);
  expect(mails).toHaveLength(2);

  const mail = await simpleParser(mails[0]);
  expect(mail.subject).toBe('[Pupen Sandbox] Žádost o přidání IP: 198.51.100.20');
  expect(mail.from?.value[0].address).toBe('noreply@pupen.org');
  expect(JSON.stringify(mail.to)).toContain('spravce@example.org');
  expect(mail.text).toContain('https://sandbox.example/cs/admin');
  expect(mail.text).not.toMatch(/^IP adresa: 9\.9\.9\.9/m); // podvržený řádek se sloučí se jménem
  expect(mail.html).toContain('&lt;b&gt;testuji&lt;/b&gt;');

  expect(audit).toHaveLength(2);
  expect(audit[0]).toContain('"actor_type":"system"');
  expect(audit[0]).toContain('198.51.100.x');
  for (const pii of ['Jana', 'jana@example.org', 'testuji', '198.51.100.20']) expect(audit[0]).not.toContain(pii);
});

test('prázdný odesílatel použije EMAIL_FROM', async () => {
  sender = '';
  expect((await send(valid, '198.51.100.30')).status).toBe(200);
  expect((await simpleParser(mails.at(-1)!)).from?.value[0].address).toBe('system@example.org');
});

test('odmítnutý odesílatel: zpráva odejde z EMAIL_FROM', async () => {
  sender = 'neznamy@example.org';
  const before = mails.length;
  expect((await send(valid, '198.51.100.31')).status).toBe(200);
  expect(mails).toHaveLength(before + 1);
  expect((await simpleParser(mails.at(-1)!)).from?.value[0].address).toBe('system@example.org');
});
