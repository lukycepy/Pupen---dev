import { isValidIco } from './partners';
import { isValidIban } from './spayd';

/** České a mezinárodní telefonní číslo: +420 123 456 789, 123456789, +421 …; 9 číslic u CZ/SK, jinak 8–15. */
export function isValidPhone(value: string): boolean {
  const v = value.replace(/[\s().-]/g, '');
  if (!/^\+?[0-9]{8,15}$/.test(v)) return false;
  if (/^(\+42[01]|0042[01])/.test(v)) return v.replace(/^(\+|00)42[01]/, '').length === 9;
  return v.startsWith('+') || v.length === 9;
}

/** Číslo účtu CZ ve tvaru [předčíslí-]číslo/kód banky, kontrola modulo 11 podle vyhlášky ČNB. */
export function isValidCzAccount(value: string): boolean {
  const m = value.replace(/\s/g, '').match(/^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/);
  if (!m) return false;
  const check = (digits: string) => [...digits.padStart(10, '0')].reduce((s, d, i) => s + Number(d) * [6, 3, 7, 9, 10, 5, 8, 4, 2, 1][i], 0) % 11 === 0;
  return (!m[1] || check(m[1])) && check(m[2]);
}

export const isValidPsc = (value: string) => /^[0-9]{3} ?[0-9]{2}$/.test(value.trim());
export { isValidIco, isValidIban };
