import { isRealName } from '@/lib/real-name';

export type BulkRow = { email: string; full_name: string; error: 'email' | 'name' | 'duplicate' | null };
export const BULK_MAX = 100;
const EMAIL = /^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]{2,}$/;

/**
 * Rozebere vložený seznam: jeden člověk na řádek, tvary `e-mail;Jméno Příjmení`, `Jméno Příjmení;e-mail`,
 * `Jméno Příjmení <e-mail>` (oddělovač středník, čárka nebo tabulátor). První řádek s hlavičkou se přeskočí.
 */
export function parseBulkUsers(text: string): BulkRow[] {
  const seen = new Set<string>();
  const out: BulkRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let email = '';
    let name = '';
    const angle = line.match(/^(.*?)<\s*([^<>\s]+)\s*>\s*$/);
    if (angle) {
      name = angle[1];
      email = angle[2];
    } else {
      const parts = line.split(/[;\t,]/).map((p) => p.trim().replace(/^"|"$/g, ''));
      email = parts.find((p) => EMAIL.test(p)) ?? parts[0] ?? '';
      name = parts.filter((p) => p !== email).join(' ');
    }
    email = email.trim().toLowerCase();
    name = name.trim().replace(/\s+/g, ' ');
    if (!out.length && !EMAIL.test(email) && /e-?mail/i.test(line)) continue;
    const error: BulkRow['error'] = !EMAIL.test(email) ? 'email' : !isRealName(name) ? 'name' : seen.has(email) ? 'duplicate' : null;
    seen.add(email);
    out.push({ email, full_name: name, error });
  }
  return out;
}
