import { isValidIco } from '@/lib/partners';

export type AresResult = { name: string; ico: string; dic: string | null; address: string };

const ARES_URL = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/';

/**
 * INT-015: údaje o subjektu z veřejného bezplatného API ARES (Ministerstvo financí). Posílá se jen IČO,
 * žádná data o uživateli. Timeout 6 s; při chybě null (formulář se vyplní ručně).
 */
export async function fetchAres(ico: string): Promise<AresResult | 'not_found' | null> {
  if (!isValidIco(ico)) return 'not_found';
  try {
    const res = await fetch(`${ARES_URL}${ico}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000), cache: 'no-store' });
    if (res.status === 404 || res.status === 400) return 'not_found';
    if (!res.ok) return null;
    const body = (await res.json()) as { obchodniJmeno?: string; ico?: string; dic?: string; sidlo?: { textovaAdresa?: string } };
    if (!body.obchodniJmeno) return 'not_found';
    return {
      name: String(body.obchodniJmeno).slice(0, 200),
      ico: String(body.ico ?? ico),
      dic: body.dic && /^[A-Z]{2}[0-9A-Z]{2,12}$/.test(body.dic) ? body.dic : null,
      address: String(body.sidlo?.textovaAdresa ?? '').slice(0, 400),
    };
  } catch {
    return null;
  }
}
