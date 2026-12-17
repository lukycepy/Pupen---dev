/** Skutečné jméno (jen písmena, mezery, tečka, apostrof a pomlčka uvnitř): odmítne prázdno a samé pomlčky. */
const NAME_PART_RE = /^\p{L}[\p{L}'’.\-]*$/u;

/** Jedno jméno nebo příjmení: aspoň 2 znaky, začíná písmenem, bez čísel. */
export function isNamePart(value: string): boolean {
  const v = value.trim();
  return v.length >= 2 && v.length <= 60 && NAME_PART_RE.test(v) && /\p{L}.*\p{L}/u.test(v);
}

/** Celé jméno: aspoň dvě slova (jméno a příjmení), každé skutečné. */
export function isRealName(value: string | null | undefined): boolean {
  const parts = (value ?? '').trim().split(/\s+/).filter(Boolean);
  return parts.length >= 2 && parts.length <= 6 && parts.every((p) => isNamePart(p) || /^\p{L}\.?$/u.test(p));
}

/** Zobrazované jméno: skutečné jméno, jinak uživatelské jméno, jinak část e-mailu před zavináčem; nikdy pomlčka. */
export function displayName(p: { full_name?: string | null; username?: string | null; email?: string | null }): string {
  const name = (p.full_name ?? '').trim();
  if (name && /\p{L}/u.test(name)) return name;
  const username = (p.username ?? '').trim();
  if (username) return username;
  const local = (p.email ?? '').split('@')[0]?.trim();
  return local || '(bez jména)';
}
