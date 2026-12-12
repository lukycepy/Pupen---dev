/** Kategorie FAQ (klíč v `faqs.category`). Starší volné texty se zobrazí tak, jak jsou. */
export const FAQ_CATEGORY_KEYS = ['membership', 'events', 'tickets', 'fappz', 'other'] as const;
export type FaqCategoryKey = (typeof FAQ_CATEGORY_KEYS)[number];

export function isFaqCategoryKey(v: unknown): v is FaqCategoryKey {
  return typeof v === 'string' && (FAQ_CATEGORY_KEYS as readonly string[]).includes(v);
}

/** Bez diakritiky a velikosti písmen – pro okamžité filtrování. */
export function foldText(v: string) {
  return v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
