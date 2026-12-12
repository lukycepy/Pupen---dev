/**
 * PII scrubber (AI-014): maskuje osobní údaje v textu dřív, než odejde do jazykového modelu
 * (lokální Ollama i jakékoli externí OpenAI-compatible API). Čistá funkce, bez závislostí.
 *
 * Maskuje: JWT tokeny, e-maily, IBAN a česká čísla účtů, čísla platebních karet,
 * rodná čísla (s lomítkem i bez – bez lomítka jen při platném datu a kontrole mod 11)
 * a telefonní čísla (CZ/SK a mezinárodní formát).
 */

export type PiiKind = 'token' | 'email' | 'iban' | 'card' | 'birth_number' | 'account' | 'phone';

export const PII_PLACEHOLDERS: Record<PiiKind, string> = {
  token: '[token]',
  email: '[e-mail]',
  iban: '[účet]',
  card: '[číslo karty]',
  birth_number: '[rodné číslo]',
  account: '[účet]',
  phone: '[telefon]',
};

/** Ověří, že 9/10 číslic (bez lomítka) dává smysl jako rodné číslo – jinak by se maskovalo každé dlouhé číslo. */
export function looksLikeBirthNumber(digits: string): boolean {
  if (!/^\d{9,10}$/.test(digits)) return false;
  const yy = Number(digits.slice(0, 2));
  let mm = Number(digits.slice(2, 4));
  const dd = Number(digits.slice(4, 6));
  if (mm > 70) mm -= 70; // od 2004 při vyčerpání řady
  else if (mm > 50) mm -= 50; // ženy
  else if (mm > 20) mm -= 20;
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return false;
  if (digits.length === 9) return yy < 54; // 9místná RČ jen do roku 1953
  const n = Number(digits.slice(0, 9));
  const check = n % 11 === 10 ? 0 : n % 11;
  return check === Number(digits[9]) || Number(digits) % 11 === 0;
}

const RULES: Array<{ kind: PiiKind; re: RegExp; test?: (m: string) => boolean }> = [
  { kind: 'token', re: /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g },
  { kind: 'email', re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  { kind: 'iban', re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g },
  { kind: 'card', re: /\b(?:\d[ -]?){13,19}\b/g },
  { kind: 'birth_number', re: /\b\d{6}\s?\/\s?\d{3,4}\b/g },
  { kind: 'birth_number', re: /\b\d{9,10}\b/g, test: (m) => looksLikeBirthNumber(m) },
  { kind: 'account', re: /\b(?:\d{1,6}-)?\d{2,10}\/\d{4}\b/g },
  { kind: 'phone', re: /(?<![\d\w])(?:(?:\+|00)\d{3}[ -]?)?\d{3}[ -]?\d{3}[ -]?\d{3}(?![\d])/g },
];

export type ScrubResult = { text: string; counts: Partial<Record<PiiKind, number>>; changed: boolean };

/** Vrátí očištěný text a počty zamaskovaných údajů podle typu (pro audit bez obsahu). */
export function scrubPiiDetailed(input: string): ScrubResult {
  let text = String(input ?? '');
  const counts: Partial<Record<PiiKind, number>> = {};
  for (const rule of RULES) {
    text = text.replace(rule.re, (m) => {
      if (rule.test && !rule.test(m)) return m;
      counts[rule.kind] = (counts[rule.kind] || 0) + 1;
      return PII_PLACEHOLDERS[rule.kind];
    });
  }
  return { text, counts, changed: Object.keys(counts).length > 0 };
}

/** Odstraní osobní údaje z textu od uživatele dřív, než odejde do jazykového modelu. */
export function scrubPii(input: string): string {
  return scrubPiiDetailed(input).text;
}
