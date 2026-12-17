/** Veřejný adresář zaměstnanců ČZU (home.czu.cz): čisté parsování a porovnání, bez sítě a DB (VOT-014, INT-027). */
export const CZU_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
export const czuPageUrl = (letter: string, page = 1) => `https://home.czu.cz/?editmode=0&letter=${letter}${page > 1 ? `&page=${page}` : ''}`;
/** Adresář stránkuje po 20 záznamech a pod tabulkou uvádí celkový počet. */
export const CZU_PAGE_SIZE = 20;
export const czuTotal = (html: string): number | null => {
  const hit = html.match(/Celkem\s+(\d+)\s+polož/);
  return hit ? Number(hit[1]) : null;
};

/** Čísla v ikoně fakulty odpovídají filtru `?fakulta=` v adresáři. */
const FACULTIES: Record<string, string> = { '1': 'FAPPZ', '2': 'FTZ', '4': 'PEF', '5': 'TF', '6': 'ČZU', '9': 'IVP', '14': 'FŽP', '15': 'FLD' };

export type CzuContact = { source_key: string; name: string; department: string; extension: string; phone: string; email: string };

const decode = (s: string) =>
  s.replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Počet lidí v tabulce včetně těch bez kontaktu; porovnává se s celkovým počtem na stránce. */
export const czuRowCount = (html: string) => html.split(/<tr[\s>]/i).slice(1).filter((row) => /<a href="\/[^"?/]+"[^>]*>[^<]+<\/a>/.test(row)).length;

export function parseCzuPage(html: string): CzuContact[] {
  const out = new Map<string, CzuContact>();
  for (const row of html.split(/<tr[\s>]/i).slice(1)) {
    const person = row.match(/<a href="\/([^"?/]+)"[^>]*>([^<]+)<\/a>/);
    if (!person) continue;
    const name = decode(person[2]).slice(0, 200);
    const email = row.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? '';
    const phone = (row.match(/\+\d[\d ]{7,}/)?.[0] ?? '').trim().slice(0, 40);
    // Bez e-mailu i telefonu nejde o kontakt (odkazy v nabídce apod.).
    if (!name || (!email && !phone)) continue;
    const digits = phone.replace(/\D/g, '');
    const key = decode(person[1]).slice(0, 100);
    out.set(key, {
      source_key: key,
      name,
      department: FACULTIES[row.match(/odkaz_bg_(\d+)_/)?.[1] ?? ''] ?? '',
      extension: digits.startsWith('42022438') ? digits.slice(-4) : '',
      phone,
      email: email.slice(0, 200),
    });
  }
  return [...out.values()];
}

const FIELDS = ['name', 'department', 'extension', 'phone', 'email'] as const;

export function diffContacts(before: CzuContact[], after: CzuContact[]): { added: CzuContact[]; changed: CzuContact[]; removed: CzuContact[] } {
  const old = new Map(before.map((c) => [c.source_key, c]));
  const next = new Set(after.map((c) => c.source_key));
  return {
    added: after.filter((c) => !old.has(c.source_key)),
    changed: after.filter((c) => old.has(c.source_key) && FIELDS.some((f) => old.get(c.source_key)![f] !== c[f])),
    removed: before.filter((c) => !next.has(c.source_key)),
  };
}
