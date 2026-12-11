export type MenuItem = { name: string; price?: string; note?: string };
export type MenuVenue = { venue: string; menu_date: string; items: MenuItem[]; updated_at: string };

/** Převod ručně vloženého textu (řádek = jídlo, volitelně `Název | cena | poznámka`) na položky menu. */
export function parseMenuText(text: string): MenuItem[] {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 60)
    .map((line) => {
      const [name, price, note] = line.split('|').map((x) => x.trim());
      return { name: (name || '').slice(0, 200), price: price?.slice(0, 40) || undefined, note: note?.slice(0, 120) || undefined };
    })
    .filter((i) => i.name);
}

export function menuItemsToText(items: MenuItem[]): string {
  return (items || []).map((i) => [i.name, i.price || '', i.note || ''].join(' | ').replace(/( \| )+$/, '')).join('\n');
}
