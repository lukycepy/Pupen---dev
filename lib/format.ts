/** Doplní proměnné `{name}` do textu ze slovníku. */
export function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}

/** Iniciály pro avatar (z jména, jinak z e-mailu). */
export function initials(name: string | null | undefined, email: string | null | undefined): string {
  const source = (name || '').trim();
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2);
    return letters.toUpperCase();
  }
  return (email || '?').slice(0, 2).toUpperCase();
}
