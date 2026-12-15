import type { DirectoryEntry } from '@/lib/members';

/** Escapování hodnoty vCard 3.0: zpětné lomítko, středník, čárka a konce řádků. */
export function vcardEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** vCard 3.0 pro seznam členů (MEM-047). Řádky končí CRLF podle RFC 2426. */
export function buildVcards(entries: Pick<DirectoryEntry, 'full_name' | 'member_position' | 'email' | 'phone'>[]): string {
  return entries
    .map((m) => {
      const parts = m.full_name.trim().split(/\s+/);
      const last = parts.length > 1 ? parts[parts.length - 1] : '';
      const first = parts.length > 1 ? parts.slice(0, -1).join(' ') : parts[0] ?? '';
      const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${vcardEscape(last)};${vcardEscape(first)};;;`, `FN:${vcardEscape(m.full_name)}`, 'ORG:Studentský spolek Pupen'];
      if (m.member_position) lines.push(`TITLE:${vcardEscape(m.member_position)}`);
      if (m.email) lines.push(`EMAIL;TYPE=INTERNET:${vcardEscape(m.email)}`);
      if (m.phone) lines.push(`TEL;TYPE=CELL:${m.phone.replace(/[^+0-9]/g, '')}`);
      lines.push('END:VCARD');
      return lines.join('\r\n');
    })
    .join('\r\n') + '\r\n';
}
