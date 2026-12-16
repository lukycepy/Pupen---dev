import { test, expect } from '@playwright/test';
import { expectNotPublic } from './not-public';
import { buildPaymentSpayd, isValidIban } from '../../lib/spayd';
import { extractTicketToken, registrationWindow, validateCustomAnswers, type CustomField } from '../../lib/registrations';

/**
 * Modul 3: registrace na akce, vstupenky, check-in.
 * Běží i bez živé DB (CI s placeholder env): modul events je výchozí skrytý (CUST-001), takže veřejné API
 * i stránka vstupenky vrací 404, admin API 401 bez tokenu a cron 401 bez CRON_SECRET.
 */

const TOKEN = 'a'.repeat(64);
const UUID = '00000000-0000-0000-0000-000000000000';

async function eventsVisible(request: import('@playwright/test').APIRequestContext) {
  const body = (await (await request.get('/api/site/modules')).json()) as { modules: string[] };
  return body.modules.includes('events');
}

test.describe('Skrytý modul events', () => {
  test('registrační API vrací 404', async ({ request }) => {
    test.skip(await eventsVisible(request), 'modul events je zapnutý');
    const res = await request.post('/api/public/events/neexistujici-akce/register', {
      data: { full_name: 'Test Testovič', email: 'test@example.com', gdpr_consent: true, lang: 'cs', custom_answers: {} },
    });
    expect(res.status()).toBe(404);
  });

  test('zrušení vstupenky vrací 404', async ({ request }) => {
    test.skip(await eventsVisible(request), 'modul events je zapnutý');
    const res = await request.post(`/api/public/tickets/${TOKEN}/cancel`, { data: {} });
    expect(res.status()).toBe(404);
  });

  test('stránka vstupenky vrací 404', async ({ page, request }) => {
    test.skip(await eventsVisible(request), 'modul events je zapnutý');
    const res = await page.goto(`/cs/vstupenka/${TOKEN}`, { waitUntil: 'domcontentloaded' });
    expectNotPublic(res?.status(), page.url());
  });
});

test.describe('Neplatná vstupenka', () => {
  test('neexistující token vrací 404', async ({ page }) => {
    const res = await page.goto(`/en/vstupenka/${TOKEN}`, { waitUntil: 'domcontentloaded' });
    expectNotPublic(res?.status(), page.url());
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

test.describe('Admin API Modulu 3 bez tokenu', () => {
  const endpoints: Array<{ method: 'get' | 'post' | 'patch'; path: string }> = [
    { method: 'get', path: `/api/admin/events/${UUID}/registrations` },
    { method: 'post', path: `/api/admin/events/${UUID}/registrations` },
    { method: 'patch', path: `/api/admin/events/${UUID}/registrations/${UUID}` },
    { method: 'get', path: `/api/admin/events/${UUID}/registrations/export` },
    { method: 'get', path: `/api/admin/events/${UUID}/check-in` },
    { method: 'post', path: `/api/admin/events/${UUID}/check-in` },
  ];
  for (const { method, path } of endpoints) {
    test(`${method.toUpperCase()} ${path} → 401`, async ({ request }) => {
      const res = await request[method](path, method === 'get' ? undefined : { data: {} });
      expect(res.status()).toBe(401);
    });
  }

  test('cron events-retention bez CRON_SECRET → 401', async ({ request }) => {
    const res = await request.post('/api/cron/events-retention');
    expect(res.status()).toBe(401);
  });

  test('check-in čtečka přesměruje nepřihlášeného na přihlášení', async ({ page }) => {
    await page.goto(`/cs/admin/check-in/${UUID}`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/cs\/prihlaseni\?next=/);
  });
});

test.describe('Čisté funkce Modulu 3', () => {
  test('SPAYD platba obsahuje účet, částku, měnu a VS', () => {
    const iban = 'CZ6508000000192000145399';
    expect(isValidIban(iban)).toBe(true);
    expect(buildPaymentSpayd({ iban, amount: 150, variableSymbol: '26001001', message: 'Ples Pupenu – Žluťoučký kůň' })).toBe(
      'SPD*1.0*ACC:CZ6508000000192000145399*AM:150.00*CC:CZK*X-VS:26001001*MSG:Ples Pupenu  Zlutoucky kun',
    );
  });

  test('token se z QR přečte z URL i samotný', () => {
    expect(extractTicketToken(`https://pupen.org/cs/vstupenka/${TOKEN}`)).toBe(TOKEN);
    expect(extractTicketToken(TOKEN)).toBe(TOKEN);
    expect(extractTicketToken('https://example.com/neco')).toBeNull();
  });

  test('registrace je výchozí vypnutá a respektuje termíny', () => {
    const base = { registration_enabled: false, registration_opens_at: null, registration_closes_at: null, status: 'planned' as const, starts_at: '2099-01-01T18:00:00Z', ends_at: null };
    expect(registrationWindow(base)).toBe('disabled');
    expect(registrationWindow({ ...base, registration_enabled: true })).toBe('open');
    expect(registrationWindow({ ...base, registration_enabled: true, registration_opens_at: '2098-12-01T00:00:00Z' })).toBe('not_yet');
    expect(registrationWindow({ ...base, registration_enabled: true, starts_at: '2000-01-01T00:00:00Z' })).toBe('closed');
  });

  test('vlastní pole: povinné, výběr jen z možností', () => {
    const fields: CustomField[] = [
      { id: 'tricko', label_cs: 'Tričko', label_en: 'T-shirt', type: 'select', required: true, options: ['S', 'M'] },
      { id: 'alergeny', label_cs: 'Alergeny', label_en: 'Allergens', type: 'text', required: false, options: [] },
    ];
    expect(validateCustomAnswers(fields, { tricko: 'M', navic: 'x' })).toEqual({ tricko: 'M' });
    expect(validateCustomAnswers(fields, { tricko: 'XL' })).toBeNull();
    expect(validateCustomAnswers(fields, {})).toBeNull();
  });
});
