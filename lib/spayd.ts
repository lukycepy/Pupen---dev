/**
 * QR platba (SPAYD, standard České bankovní asociace) pro dobrovolný dar spolku (WEB-049).
 * Jen IBAN a zpráva pro příjemce, částku si dárce zvolí sám.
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

export function buildSpayd(iban: string, message: string): string {
  const clean = message.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[*]/g, ' ').slice(0, 60);
  return `SPD*1.0*ACC:${iban.replace(/\s+/g, '').toUpperCase()}*CC:CZK*MSG:${clean}`;
}
