/** E-shop: sdílené typy a výpočty (bez 'use client'). Závazné ceny počítá databáze (shop_create_order). */
export const SHOP_CATEGORIES = ['clothing', 'accessory', 'bundle', 'digital', 'voucher'] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];
export const SHOP_LABELS = ['new', 'bestseller', 'limited', 'members_only'] as const;
export const ORDER_STATUSES = ['new', 'paid', 'ready', 'issued', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type Variant = { id: string; product_id: string; label: string; stock: number; min_stock: number; inv_item_id: string | null; active: boolean; sort: number };
export type Product = {
  id: string; slug: string; category: ShopCategory; name_cs: string; name_en: string; description_cs: string; description_en: string; size_guide_cs: string; size_guide_en: string;
  price_czk: number; member_price_czk: number | null; images: string[]; labels: string[]; members_only: boolean; preorder_wave: string; preorder_until: string | null;
  limited_until: string | null; related: string[]; bundle_items: { product_id: string; qty: number }[]; digital_path: string | null; active: boolean; deleted_at?: string | null;
};
export type OrderItem = { id: string; product_id: string | null; name: string; qty: number; unit_price: number; preorder_wave: string; components: { variant_id: string; qty: number; label: string }[]; returned: number };
export type Order = {
  id: string; number: number; token: string; user_id: string | null; email: string; name: string; status: OrderStatus; payment: 'qr' | 'cash'; channel: 'web' | 'pos';
  subtotal: number; discount: number; voucher_used: number; tip: number; total: number; vs: string; note: string; internal_note: string; pickup_slot: string;
  log: { at: string; text: string }[]; paid_at: string | null; created_at: string; items: OrderItem[];
};
export type ShopConfig = {
  open: boolean; closed_cs: string; closed_en: string; iban: string; expire_days: number; pickup_location: string; pickup_slots: string[];
  admin_emails: string[]; cash_account_id: string | null; terms_cs: string; terms_en: string;
};
export const DEFAULT_SHOP_CONFIG: ShopConfig = { open: false, closed_cs: '', closed_en: '', iban: '', expire_days: 7, pickup_location: 'A341', pickup_slots: [], admin_emails: [], cash_account_id: null, terms_cs: '', terms_en: '' };

export const isPreorder = (p: Pick<Product, 'preorder_wave' | 'preorder_until'>, now: number) => !!p.preorder_wave && (!p.preorder_until || Date.parse(p.preorder_until) > now);

/** Které varianty se u produktu vybírají: sám sebe, nebo každá položka balíčku. */
export const variantSlots = (p: Pick<Product, 'id' | 'category' | 'bundle_items'>): { product_id: string; qty: number }[] =>
  p.category === 'bundle' ? p.bundle_items : p.category === 'clothing' || p.category === 'accessory' ? [{ product_id: p.id, qty: 1 }] : [];

/** Souhrn předobjednávkové vlny pro tiskárnu (SHP-025): varianta → počet kusů. */
export function waveSummary(orders: Pick<Order, 'status' | 'items'>[], wave: string): [string, number][] {
  const out = new Map<string, number>();
  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    for (const i of o.items) if (i.preorder_wave === wave) for (const c of i.components) out.set(c.label, (out.get(c.label) ?? 0) + c.qty * (i.qty - i.returned));
  }
  return [...out].filter(([, n]) => n > 0).sort((a, b) => a[0].localeCompare(b[0], 'cs'));
}
