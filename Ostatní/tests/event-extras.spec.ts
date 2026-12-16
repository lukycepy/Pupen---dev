import { test, expect } from '@playwright/test';
import { expectNotPublic } from './not-public';
import { facebookEventText, plainText } from '../../lib/event-export';
import { forecastWindow, pickForecast, weatherKind } from '../../lib/weather';

/** EVT-027/031/052/053/056, INT-037: čisté funkce a veřejná/admin API bez DB. */

test.describe('Počasí (EVT-056, INT-037)', () => {
  test('WMO kódy → skupiny', () => {
    expect(weatherKind(0)).toBe('clear');
    expect(weatherKind(3)).toBe('cloudy');
    expect(weatherKind(45)).toBe('fog');
    expect(weatherKind(53)).toBe('drizzle');
    expect(weatherKind(63)).toBe('rain');
    expect(weatherKind(81)).toBe('showers');
    expect(weatherKind(73)).toBe('snow');
    expect(weatherKind(96)).toBe('thunder');
  });

  test('okno předpovědi je max 14 dní', () => {
    const now = Date.parse('2026-12-15T10:00:00Z');
    expect(forecastWindow('2026-12-20T10:00:00Z', now)).toBe(true);
    expect(forecastWindow('2026-12-31T10:00:00Z', now)).toBe(false);
    expect(forecastWindow('2026-12-01T10:00:00Z', now)).toBe(false);
    expect(forecastWindow('nesmysl', now)).toBe(false);
  });

  test('výběr dne z odpovědi Open-Meteo, neplatná data = null', () => {
    const raw = { daily: { time: ['2026-12-20', '2026-12-21'], weather_code: [61, 0], temperature_2m_max: [4.6, 8], temperature_2m_min: [-1.2, 2], precipitation_probability_max: [80, null] } };
    expect(pickForecast(raw, '2026-12-20')).toEqual({ kind: 'rain', tempMax: 5, tempMin: -1, rainChance: 80 });
    expect(pickForecast(raw, '2026-12-21')?.rainChance).toBeNull();
    expect(pickForecast(raw, '2026-12-25')).toBeNull();
    expect(pickForecast({}, '2026-12-20')).toBeNull();
    expect(pickForecast(null, '2026-12-20')).toBeNull();
  });
});

test.describe('Text pro Facebook (EVT-053)', () => {
  test('odstraní značky a doplní odkaz a cenu', () => {
    expect(plainText('## Nadpis\n**Tučně** a [odkaz](https://a.cz)\n:::info\nTip\n:::\n[[Tlačítko|https://b.cz]]')).toBe('Nadpis\nTučně a odkaz (https://a.cz)\n\nTip\n\nTlačítko');
    const fb = facebookEventText(
      { title_cs: 'Kvíz', title_en: 'Quiz', description_cs: '**Hrajeme**', description_en: '', starts_at: '2026-12-20T18:00:00Z', ends_at: null, location_name: 'A341', location_address: '', price_czk: 0 },
      'cs',
      'https://pupen.org/cs/akce/kviz',
    );
    expect(fb.name).toBe('Kvíz');
    expect(fb.place).toBe('A341');
    expect(fb.description).toContain('Hrajeme');
    expect(fb.description).toContain('Zdarma');
    expect(fb.description).toContain('https://pupen.org/cs/akce/kviz');
  });
});

test.describe('API', () => {
  test('dotazník po akci: neplatný token → 404', async ({ request }) => {
    expect((await request.post('/api/public/tickets/neplatny/feedback', { data: { rating: 5 } })).status()).toBe(404);
  });

  test('admin výsledky dotazníku bez přihlášení → 401', async ({ request }) => {
    expect((await request.get('/api/admin/events/00000000-0000-4000-8000-000000000000/feedback')).status()).toBe(401);
  });

  test('prezenční listina bez přihlášení přesměruje na přihlášení', async ({ request }) => {
    const res = await request.get('/cs/admin/prezencni-listina/00000000-0000-4000-8000-000000000000', { maxRedirects: 0 });
    expect([302, 307, 308]).toContain(res.status());
  });

  test('výpis akcí s filtry: skrytý modul 404, jinak 200', async ({ request }) => {
    const { modules } = (await (await request.get('/api/site/modules')).json()) as { modules: string[] };
    const res = await request.get('/cs/akce?od=2026-12-01&do=2026-12-31&volno=1&typ=neexistuje', { maxRedirects: 0 });
    if (modules.includes('events')) expect(res.status()).toBe(200);
    else expectNotPublic(res.status(), res.headers()['location']);
  });
});
