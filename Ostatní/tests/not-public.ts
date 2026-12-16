import { expect } from '@playwright/test';

/**
 * Skrytý modul pro anonyma = 404. Modul nastavený na „members“ (správce ho tak přepnul v Admin → Nastavení)
 * anonyma místo toho pošle na přihlášení (stránky) nebo vrátí 401 (API). Obojí znamená „veřejně nedostupné“,
 * takže testy skrytých modulů musí obstát v obou stavech.
 */
export function expectNotPublic(status: number | undefined, finalUrl?: string, label = '') {
  const redirectedToLogin = !!finalUrl && /\/prihlaseni/.test(finalUrl);
  expect(redirectedToLogin || status === 404 || status === 401 || status === 403, `${label} status=${status} url=${finalUrl ?? ''}`).toBe(true);
}
