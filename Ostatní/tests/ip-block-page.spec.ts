import { test, expect } from '@playwright/test';
import { NextRequest } from 'next/server';
import { DEFAULT_BLOCK_PAGE, isSafeButtonUrl, parseBlockPage, renderBlockPage, type BlockPageSettings } from '../../lib/block-page';
import { proxy } from '../../proxy';

/**
 * Stránka blokace IP whitelistu (CUST-003). Renderer a proxy se testují přímo, bez serveru a bez DB;
 * jen kontrola 401 u uploadu potřebuje běžící aplikaci.
 */

const BASE_MESSAGE = 'Vaše IP není v seznamu povolených, kontaktujte prosím správce webu';

const custom: BlockPageSettings = {
  ...DEFAULT_BLOCK_PAGE,
  title_cs: 'Sandbox je zavřený',
  title_en: 'Sandbox is closed',
  image_url: 'https://example.org/foto.webp',
  show_client_ip: true,
  buttons: [
    { id: 'a', label_cs: 'Web', label_en: 'Website', url: 'https://pupen.org', variant: 'primary' },
    { id: 'b', label_cs: 'Napsat', label_en: '', url: 'mailto:info@pupen.org', variant: 'secondary' },
  ],
};

test.describe('Renderer stránky 403', () => {
  test('výchozí stav (CUST-001): základní hláška, nic volitelného', () => {
    const html = renderBlockPage({ settings: DEFAULT_BLOCK_PAGE, lang: 'cs', clientIp: '203.0.113.5' });
    expect(html).toContain(BASE_MESSAGE);
    for (const absent of ['<img', 'client-ip', '<a ', '<script', 'Sandbox je zavřený']) expect(html).not.toContain(absent);
  });

  test('vlastní obsah, jazyk a bezpečné externí odkazy', () => {
    const html = renderBlockPage({ settings: custom, lang: 'en', clientIp: '203.0.113.5' });
    expect(html).toContain('Sandbox is closed');
    expect(html).toContain('href="https://pupen.org" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('href="mailto:info@pupen.org">Napsat</a>');
    expect(html).toContain('<code id="client-ip">203.0.113.5</code>');
    expect(html).toContain('<img src="https://example.org/foto.webp"');
  });

  test('texty se escapují', () => {
    const attack = '"><script>alert(1)</script>';
    const html = renderBlockPage({ settings: { ...custom, show_client_ip: false, title_cs: attack, message_cs: attack, image_alt_cs: attack }, lang: 'cs' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  test('povolené jsou jen https, mailto, tel a lokální cesta', () => {
    for (const ok of ['https://pupen.org/x?a=1', 'mailto:a@b.cz', 'tel:+420123456789', '/cs']) expect(isSafeButtonUrl(ok), ok).toBe(true);
    for (const bad of ['javascript:alert(1)', 'http://pupen.org', '//evil.com', '/\\evil.com', '/\t/evil.com', 'data:text/html,x', 'https://', 'mailto:', ' https://a.cz']) {
      expect(isSafeButtonUrl(bad), bad).toBe(false);
    }
  });

  test('čtení z DB zahodí neplatné položky a doplní výchozí zprávu', () => {
    const parsed = parseBlockPage({ message_cs: '  ', image_url: 'javascript:alert(1)', buttons: [null, { label_cs: 'X', url: 'javascript:1' }] });
    expect(parsed).toEqual(DEFAULT_BLOCK_PAGE);
    expect(parseBlockPage(null)).toEqual(DEFAULT_BLOCK_PAGE);
  });
});

test.describe('Proxy: rozlišení HTML a JSON', () => {
  const ENV = { PUPEN_SANDBOX: '1', NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  const realFetch = globalThis.fetch;
  const realEnv = { ...process.env };

  test.beforeAll(() => {
    Object.assign(process.env, ENV);
    // IP je zablokovaná a čtení obsahu stránky selže (simulace výpadku DB).
    globalThis.fetch = (async (input: RequestInfo | URL) =>
      String(input).includes('check_sandbox_ip') ? Response.json(false) : new Response('down', { status: 500 })) as typeof fetch;
  });

  test.afterAll(() => {
    globalThis.fetch = realFetch;
    for (const key of Object.keys(ENV)) {
      if (realEnv[key] === undefined) delete process.env[key];
      else process.env[key] = realEnv[key];
    }
  });

  const call = (path: string, accept: string) => proxy(new NextRequest(`http://localhost${path}`, { headers: { accept, 'x-forwarded-for': '198.51.100.7' } }));

  test('API a požadavky bez text/html dostanou JSON 403', async () => {
    for (const [path, accept] of [['/api/admin/settings', 'text/html'], ['/cs', 'application/json'], ['/logo.png', 'image/*']]) {
      const res = await call(path, accept);
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe('ip_not_allowed');
    }
  });

  test('prohlížeč dostane HTML 403 v jazyce URL i při výpadku DB', async () => {
    const cs = await call('/', 'text/html');
    expect(cs.status).toBe(403);
    expect(cs.headers.get('content-type')).toContain('text/html');
    expect(await cs.text()).toContain(BASE_MESSAGE);
    expect(await (await call('/en/admin', 'text/html')).text()).toContain('Your IP address is not on the allow list');
  });
});

test.describe('Upload obrázku', () => {
  test('bez přihlášení vrací 401', async ({ request }) => {
    const res = await request.post('/api/admin/settings/whitelist-image', { multipart: { file: { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('x') } } });
    expect(res.status()).toBe(401);
  });
});
