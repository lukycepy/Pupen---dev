export type CanteenSourceType = 'food_czu' | 'menicka_email' | 'manual';
export type CanteenConsent = 'pending' | 'approved' | 'manual_only';

/** Strukturované fakta o jídle – žádné fotky, loga ani surový text. */
export type CanteenDish = {
  category: string;
  name: string;
  allergens?: string;
  price_regular?: number | null;
  price_student?: number | null;
};

export type CanteenVenue = {
  id: string;
  name: string;
  operator_name: string | null;
  source_type: CanteenSourceType;
  external_id: string | null;
  match_name: string | null;
  source_url: string | null;
  consent_status: CanteenConsent;
  consent_note: string | null;
  is_active: boolean;
  sort_order: number;
  opening_hours: string | null;
};

export type CanteenSyncState = {
  public_enabled: boolean;
  food_czu_enabled: boolean;
  menicka_email_enabled: boolean;
  paused_until: string | null;
  last_error: string | null;
  last_synced_at: string | null;
};

export const CANTEEN_SOURCE_TYPES: CanteenSourceType[] = ['food_czu', 'menicka_email', 'manual'];
export const CANTEEN_CONSENTS: CanteenConsent[] = ['pending', 'approved', 'manual_only'];

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n * 100) / 100 : null;
};

/** Ruční text: řádek `Kategorie | Název | běžná cena | studentská cena | alergeny`. */
export function parseDishText(text: string): CanteenDish[] {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 80)
    .map((line) => {
      const [category, name, regular, student, allergens] = line.split('|').map((x) => x.trim());
      return {
        category: (category || 'Hlavní jídlo').slice(0, 60),
        name: (name || '').slice(0, 200),
        price_regular: num(regular),
        price_student: num(student),
        ...(allergens ? { allergens: allergens.slice(0, 60) } : {}),
      } as CanteenDish;
    })
    .filter((d) => d.name);
}

export function dishesToText(items: CanteenDish[]): string {
  return (items || [])
    .map((i) => [i.category || '', i.name, i.price_regular ?? '', i.price_student ?? '', i.allergens || ''].join(' | ').replace(/( \| )+$/, ''))
    .join('\n');
}

/** Bezpečně převede libovolný JSON z DB na seznam jídel (i pro starší záznamy ve tvaru {name, price}). */
export function normalizeDishes(raw: unknown): CanteenDish[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => {
      const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
      return {
        category: String(o.category || 'Hlavní jídlo').slice(0, 60),
        name: String(o.name || '').slice(0, 200),
        allergens: o.allergens ? String(o.allergens).slice(0, 60) : undefined,
        price_regular: num(o.price_regular ?? o.price),
        price_student: num(o.price_student),
      };
    })
    .filter((d) => d.name);
}
