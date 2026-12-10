/**
 * Normalizace kódu vstupenky z QR / ručního zadání.
 *
 * Podporované vstupy:
 * - `PUPEN-TICKET:<token>` (starší QR),
 * - URL validační stránky `…/admin/tickets/validate?token=<token>[.<podpis>]` (nebo `#<token>`),
 * - holý `<token>` nebo podepsaný `<token>.<podpis>` (HMAC, viz lib/tickets/signing.ts).
 *
 * Bez závislosti na Node (importuje se i z klientských komponent). Výstup obsahuje jen
 * `[A-Za-z0-9_-]` – token se pak skládá do PostgREST filtru `.or(qr_token.eq.X,…)`, takže
 * čárky, tečky a závorky by jinak umožnily filter injection (podvržení jiné vstupenky).
 */

const MAX_TOKEN_LENGTH = 128;

function extractRaw(raw: unknown) {
  const value = String(raw || '').trim();
  if (!value) return '';

  if (value.toUpperCase().startsWith('PUPEN-TICKET:')) {
    return value.slice('PUPEN-TICKET:'.length).trim();
  }

  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      const queryToken = String(url.searchParams.get('token') || '').trim();
      if (queryToken) return queryToken;
      const hashToken = String(url.hash || '').replace(/^#/, '').trim();
      if (hashToken) return hashToken;
    } catch {}
    return '';
  }

  return value;
}

function clean(part: string) {
  return part.replace(/[^A-Za-z0-9_-]/g, '').slice(0, MAX_TOKEN_LENGTH);
}

/** Rozloží kód na token a (případný) podpis. Obě části jsou bezpečné pro DB filtr. */
export function parseTicketCode(raw: unknown): { token: string; signature: string | null } {
  const value = extractRaw(raw);
  if (!value) return { token: '', signature: null };
  const dot = value.indexOf('.');
  if (dot === -1) return { token: clean(value), signature: null };
  const token = clean(value.slice(0, dot));
  const signature = clean(value.slice(dot + 1)) || null;
  return { token, signature };
}

/** Vrátí čistý token vstupenky (bez podpisu). */
export function normalizeTicketToken(raw: unknown) {
  return parseTicketCode(raw).token;
}
