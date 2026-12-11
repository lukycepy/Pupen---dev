/** Normalizace čísla lístku pro porovnání (mezery, velikost písmen, vedoucí nuly). */
export function normalizeTicket(v: unknown): string {
  const s = String(v ?? '').trim().replace(/\s+/g, '').toUpperCase();
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
}

export function ticketsMatch(a: unknown, b: unknown): boolean {
  const x = normalizeTicket(a);
  return x !== '' && x === normalizeTicket(b);
}
