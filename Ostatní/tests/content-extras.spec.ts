import { test, expect } from '@playwright/test';
import { headingsOf, parseBlocks, parseInline, readingMinutes, slugifyHeading, stripMarkup, TOC_MIN_HEADINGS } from '../../lib/rich-text';
import { articleJsonLd, eventJsonLd, jsonLdString } from '../../lib/seo';

/** WEB-020/032/033/040/041/042/046: čisté funkce (bez DB) a veřejné API. */

test.describe('Markdown bloky (WEB-042)', () => {
  test('nadpisy, seznamy, citace, tlačítko, galerie a upozornění', () => {
    const blocks = parseBlocks(
      ['## První', '', '### Podnadpis', '', '- a\n- b', '', '1. x\n2. y', '', '> citát', '', '[[Přihlásit se|https://example.org/x]]', '', '![A](https://example.org/a.png)\n![B](https://example.org/b.png)', '', ':::warning\nPozor **tady**.\n\nDruhý odstavec.\n:::', '', '---'].join('\n'),
    );
    expect(blocks.map((b) => b.t)).toEqual(['h2', 'h3', 'ul', 'ol', 'quote', 'button', 'gallery', 'callout', 'hr']);
    const callout = blocks[7];
    expect(callout.t === 'callout' && callout.blocks.length).toBe(2);
  });

  test('inline: tučné, kurzíva, kód, odkaz; nebezpečné URL zůstanou textem', () => {
    const parts = parseInline('**t** *k* `c` [ok](https://a.cz) [zlo](javascript:alert(1))');
    expect(parts.filter((p) => p.t !== 'text').map((p) => p.t)).toEqual(['bold', 'italic', 'code', 'link']);
    expect(parts.some((p) => p.t === 'link' && p.href.startsWith('javascript'))).toBe(false);
    expect(parseBlocks('[[X|javascript:alert(1)]]')[0].t).toBe('p');
    expect(parseBlocks('![x](http://insecure.cz/a.png)')[0].t).toBe('p');
  });

  test('HTML se nikdy nestane značkou', () => {
    const [block] = parseBlocks('<script>alert(1)</script>');
    expect(block.t).toBe('p');
    expect(JSON.stringify(block)).toContain('<script>');
  });

  test('obsah (TOC) a unikátní id nadpisů', () => {
    const h = headingsOf(parseBlocks('## Úvod\n\ntext\n\n## Úvod\n\n## Konec'));
    expect(h.map((x) => x.id)).toEqual(['uvod', 'uvod-2', 'konec']);
    expect(h.length).toBeGreaterThanOrEqual(TOC_MIN_HEADINGS);
    expect(slugifyHeading('Žluťoučký kůň!')).toBe('zlutoucky-kun');
    expect(slugifyHeading('???')).toBe('sekce');
  });

  test('doba čtení ignoruje značky', () => {
    const words = Array.from({ length: 400 }, () => 'slovo').join(' ');
    expect(readingMinutes(words)).toBe(2);
    expect(readingMinutes('')).toBe(1);
    expect(stripMarkup('## H\n[odkaz](https://a.cz) **tučně**')).toBe('H\nodkaz tučně');
  });
});

test.describe('JSON-LD (WEB-046)', () => {
  test('serializace escapuje < a oddělovače řádků', () => {
    const s = jsonLdString({ a: '</script><b>', b: ' ' });
    expect(s).not.toContain('<');
    expect(s).not.toContain(' ');
    expect(JSON.parse(s).a).toBe('</script><b>');
  });

  test('Article a Event', () => {
    const article = articleJsonLd({ article: { published_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-02T10:00:00Z', cover_image_url: '/x.png' }, title: 'T', description: 'D', url: 'https://pupen.org/cs/aktuality/t', base: 'https://pupen.org', publisher: 'Pupen', lang: 'cs' });
    expect(article['@type']).toBe('Article');
    expect(article.image).toBe('https://pupen.org/x.png');
    const event = eventJsonLd({ event: { starts_at: '2026-12-20T18:00:00Z', ends_at: null, status: 'cancelled', location_name: 'A341', location_address: '', cover_image_url: null }, title: 'E', description: '', url: 'https://pupen.org/cs/akce/e', base: 'https://pupen.org', publisher: 'Pupen', lang: 'cs' });
    expect(event.eventStatus).toBe('https://schema.org/EventCancelled');
    expect(event.location['@type']).toBe('Place');
    expect(eventJsonLd({ event: { starts_at: 'x', ends_at: null, status: 'planned', location_name: '', location_address: '', cover_image_url: null }, online: true, title: 'E', description: '', url: 'https://pupen.org', base: 'https://pupen.org', publisher: 'P', lang: 'cs' }).location['@type']).toBe('VirtualLocation');
  });
});

test.describe('Hodnocení užitečnosti (WEB-040)', () => {
  test('neplatný vstup → 400', async ({ request }) => {
    expect((await request.post('/api/feedback/article', { data: { slug: 'Neplatný slug', helpful: true } })).status()).toBe(400);
    expect((await request.post('/api/feedback/article', { data: { slug: 'ok', helpful: 'ano' } })).status()).toBe(400);
  });

  test('skrytý modul aktuality → 404', async ({ request }) => {
    const { modules } = (await (await request.get('/api/site/modules')).json()) as { modules: string[] };
    test.skip(modules.includes('news'), 'modul news je zapnutý');
    expect((await request.post('/api/feedback/article', { data: { slug: 'nejaky-clanek', helpful: true } })).status()).toBe(404);
  });
});
