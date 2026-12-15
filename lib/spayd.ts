/**
 * QR platba (SPAYD, standard České bankovní asociace, `SPD*1.0*…`). Generuje se lokálně, bez placených API (CUST-005).
 * - buildSpayd: dobrovolný dar spolku (WEB-049), jen IBAN a zpráva, částku si dárce zvolí sám.
 * - buildPaymentSpayd: platba za registraci na akci (EVT-016, FIN-003) s částkou a variabilním symbolem.
 */
export function isValidIban(iban: string): boolean {
  const value = iban.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(value)) return false;
  const rearranged = value.slice(4) + value.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const digits = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}

/** Text pro SPAYD: bez diakritiky a bez hvězdičky (oddělovač polí). */
function spaydText(value: string, max: number): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[*]/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, max);
}

export function buildSpayd(iban: string, message: string): string {
  return `SPD*1.0*ACC:${iban.replace(/\s+/g, '').toUpperCase()}*CC:CZK*MSG:${spaydText(message, 60)}`;
}

export function buildPaymentSpayd(options: { iban: string; amount: number; variableSymbol?: string | null; message?: string }): string {
  const parts = ['SPD', '1.0', `ACC:${options.iban.replace(/\s+/g, '').toUpperCase()}`, `AM:${options.amount.toFixed(2)}`, 'CC:CZK'];
  if (options.variableSymbol && /^[0-9]{1,10}$/.test(options.variableSymbol)) parts.push(`X-VS:${options.variableSymbol}`);
  const msg = options.message ? spaydText(options.message, 60) : '';
  if (msg) parts.push(`MSG:${msg}`);
  return parts.join('*');
}

/** IBAN ve skupinách po čtyřech znacích pro zobrazení. */
export function formatIban(iban: string): string {
  return iban.replace(/\s+/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim();
}
