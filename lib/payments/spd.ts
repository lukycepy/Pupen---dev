/**
 * QR platba podle českého standardu Short Payment Descriptor (SPD 1.0, ČBA).
 *
 * Formát: `SPD*1.0*ACC:<IBAN>[+<BIC>]*AM:<částka>*CC:CZK*X-VS:<VS>*MSG:<zpráva>*RN:<příjemce>`
 *  - ACC je povinný a musí to být IBAN (české číslo účtu se převede funkcí `czechAccountToIban`),
 *  - AM max. 10 znaků s desetinnou tečkou, CC = ISO 4217 (u nás vždy CZK),
 *  - X-VS / X-SS / X-KS jen číslice (VS a SS max. 10, KS max. 10),
 *  - MSG max. 60 znaků, RN max. 35 znaků,
 *  - hvězdička je oddělovač, proto se v hodnotách nesmí objevit (a `%` slouží k escapování).
 *
 * Modul je čistý (bez I/O) – používá ho server (API, e-maily, PDF) i klient.
 */

export type SpdPaymentInput = {
  /** IBAN nebo české číslo účtu `prefix-cislo/banka`. */
  account: string;
  bic?: string | null;
  amount?: number | null;
  currency?: string | null;
  vs?: string | null;
  ss?: string | null;
  ks?: string | null;
  message?: string | null;
  recipientName?: string | null;
  /** Datum splatnosti (ISO nebo Date). */
  dueDate?: string | Date | null;
};

export type SpdBuildResult =
  | { ok: true; spd: string; iban: string; vs: string | null; message: string | null }
  | { ok: false; error: 'INVALID_ACCOUNT' | 'INVALID_AMOUNT' | 'INVALID_CURRENCY' };

const CZ_ACCOUNT_RE = /^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/;
const PREFIX_WEIGHTS = [10, 5, 8, 4, 2, 1];
const NUMBER_WEIGHTS = [6, 3, 7, 9, 10, 5, 8, 4, 2, 1];

function weightedMod11(digits: string, weights: number[]) {
  const padded = digits.padStart(weights.length, '0');
  let sum = 0;
  for (let i = 0; i < weights.length; i += 1) sum += Number(padded[i]) * weights[i];
  return sum % 11 === 0;
}

/** mod 97 pro libovolně dlouhý číselný řetězec (IBAN). */
function mod97(numeric: string) {
  let rest = 0;
  for (let i = 0; i < numeric.length; i += 7) {
    rest = Number(String(rest) + numeric.slice(i, i + 7)) % 97;
  }
  return rest;
}

function ibanToNumeric(rearranged: string) {
  return rearranged.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
}

export function normalizeIban(input: string) {
  return String(input || '').replace(/\s+/g, '').toUpperCase();
}

export function isValidIban(input: string) {
  const iban = normalizeIban(input);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  if (iban.startsWith('CZ') && iban.length !== 24) return false;
  return mod97(ibanToNumeric(iban.slice(4) + iban.slice(0, 4))) === 1;
}

/** Převod českého čísla účtu (`19-2000145399/0800`) na IBAN. Vrací null pro neplatný účet. */
export function czechAccountToIban(input: string): string | null {
  const m = String(input || '').replace(/\s+/g, '').match(CZ_ACCOUNT_RE);
  if (!m) return null;
  const prefix = (m[1] || '').padStart(6, '0');
  const number = m[2].padStart(10, '0');
  const bank = m[3];
  if (!weightedMod11(prefix, PREFIX_WEIGHTS) || !weightedMod11(number, NUMBER_WEIGHTS)) return null;
  const bban = `${bank}${prefix}${number}`;
  const check = 98 - mod97(ibanToNumeric(`${bban}CZ00`));
  const iban = `CZ${String(check).padStart(2, '0')}${bban}`;
  return isValidIban(iban) ? iban : null;
}

/** Přijme IBAN i české číslo účtu, vrátí normalizovaný IBAN nebo null. */
export function resolveIban(account: string | null | undefined): string | null {
  const raw = String(account || '').trim();
  if (!raw) return null;
  const compact = normalizeIban(raw);
  if (/^[A-Z]{2}\d{2}/.test(compact)) return isValidIban(compact) ? compact : null;
  return czechAccountToIban(raw);
}

/** IBAN → české číslo účtu pro zobrazení (CZ65 0800 0000 1920 0014 5399 → 19-2000145399/0800). */
export function ibanToCzechAccount(iban: string): string | null {
  const v = normalizeIban(iban);
  if (!/^CZ\d{22}$/.test(v)) return null;
  const bank = v.slice(4, 8);
  const prefix = v.slice(8, 14).replace(/^0+/, '');
  const number = v.slice(14).replace(/^0+/, '') || '0';
  return `${prefix ? `${prefix}-` : ''}${number}/${bank}`;
}

export function formatIban(iban: string) {
  return normalizeIban(iban).replace(/(.{4})/g, '$1 ').trim();
}

/** Odstraní diakritiku a znaky, které SPD nedovoluje (oddělovač `*`, escape `%`). */
export function sanitizeSpdText(input: unknown, maxLength: number) {
  const s = String(input ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[*%]/g, ' ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.slice(0, maxLength).trim();
}

export function normalizeSymbol(input: unknown, maxDigits = 10): string | null {
  const digits = String(input ?? '').replace(/\D/g, '');
  if (!digits) return null;
  return digits.length <= maxDigits ? digits : null;
}

function formatAmount(amount: number) {
  return (Math.round(amount * 100) / 100).toFixed(2);
}

function formatDueDate(value: string | Date) {
  const d = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(d)
    .split('-');
  return parts.join('');
}

export const SPD_MAX_AMOUNT = 9_999_999.99;

/**
 * Sestaví SPD řetězec. Variabilní symbol delší než 10 číslic (starší objednávky) se do X-VS nedá,
 * proto se v tom případě přesune do zprávy pro příjemce, aby šla platba dohledat.
 */
export function buildSpdString(input: SpdPaymentInput): SpdBuildResult {
  const iban = resolveIban(input.account);
  if (!iban) return { ok: false, error: 'INVALID_ACCOUNT' };

  const currency = String(input.currency || 'CZK').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: 'INVALID_CURRENCY' };

  const parts: string[] = ['SPD', '1.0'];
  const bic = String(input.bic || '').replace(/\s+/g, '').toUpperCase();
  parts.push(`ACC:${iban}${/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(bic) ? `+${bic}` : ''}`);

  if (input.amount != null) {
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > SPD_MAX_AMOUNT) return { ok: false, error: 'INVALID_AMOUNT' };
    parts.push(`AM:${formatAmount(amount)}`);
  }
  parts.push(`CC:${currency}`);

  const rawVs = String(input.vs ?? '').replace(/\D/g, '');
  const vs = normalizeSymbol(rawVs, 10);
  const ss = normalizeSymbol(input.ss, 10);
  const ks = normalizeSymbol(input.ks, 10);

  if (input.dueDate) {
    const dt = formatDueDate(input.dueDate);
    if (dt) parts.push(`DT:${dt}`);
  }

  let message = sanitizeSpdText(input.message, 60);
  if (!vs && rawVs) message = sanitizeSpdText(`VS ${rawVs}${message ? ` ${message}` : ''}`, 60);
  if (message) parts.push(`MSG:${message}`);

  const rn = sanitizeSpdText(input.recipientName, 35);
  if (rn) parts.push(`RN:${rn}`);
  if (vs) parts.push(`X-VS:${vs}`);
  if (ss) parts.push(`X-SS:${ss}`);
  if (ks) parts.push(`X-KS:${ks}`);

  return { ok: true, spd: parts.join('*'), iban, vs, message: message || null };
}

/** URL na vlastní endpoint, který QR vykreslí (účet si server bere z `payment_settings`). */
export function buildPaymentQrPath(input: { amount?: number | null; vs?: string | null; message?: string | null; format?: 'svg' | 'png'; size?: number }) {
  const q = new URLSearchParams();
  if (input.amount != null && Number.isFinite(Number(input.amount)) && Number(input.amount) > 0) q.set('am', formatAmount(Number(input.amount)));
  const vs = String(input.vs ?? '').replace(/\D/g, '');
  if (vs) q.set('vs', vs);
  const msg = sanitizeSpdText(input.message, 60);
  if (msg) q.set('msg', msg);
  if (input.format === 'png') q.set('format', 'png');
  if (input.size) q.set('size', String(Math.round(input.size)));
  return `/api/payments/qr?${q.toString()}`;
}
