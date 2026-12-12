import { z } from 'zod';

export const MERCH_ORDER_STATUSES = ['pending_payment', 'paid', 'ready_for_pickup', 'picked_up', 'cancelled'] as const;
export type MerchOrderStatus = (typeof MERCH_ORDER_STATUSES)[number];

export const MERCH_CATEGORIES = ['clothing', 'accessories', 'stationery', 'other'] as const;
export type MerchCategory = (typeof MERCH_CATEGORIES)[number];

export type MerchItemRow = {
  id: string;
  name_cs: string;
  name_en: string | null;
  description_cs: string;
  description_en: string;
  price_czk: number;
  image_url: string | null;
  category: MerchCategory;
  active: boolean;
  sort_order: number;
};

export type MerchVariantRow = {
  id: string;
  item_id: string;
  size: string | null;
  color: string | null;
  stock_qty: number;
  active: boolean;
  sort_order: number;
};

export type MerchOrderRow = {
  id: string;
  created_at: string;
  user_id: string | null;
  customer_name: string;
  customer_email: string;
  note: string | null;
  lang: 'cs' | 'en';
  total_czk: number;
  variable_symbol: string;
  status: MerchOrderStatus;
  pickup_code: string;
  paid_amount: number | null;
  paid_at: string | null;
  picked_up_at: string | null;
  cancelled_at: string | null;
  bank_transaction_id: string | null;
  discount_czk?: number;
  coupon_code?: string | null;
  payment_method?: 'bank_transfer' | 'cash' | 'qr_pos';
  voucher_code?: string | null;
  voucher_czk?: number;
};

export type MerchOrderItemRow = {
  id: string;
  order_id: string;
  item_name: string;
  variant_label: string | null;
  unit_price: number;
  qty: number;
};

export function variantLabel(v: { size?: string | null; color?: string | null }) {
  return [v.size, v.color].map((s) => String(s || '').trim()).filter(Boolean).join(' / ');
}

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const merchItemInput = z.object({
  name_cs: z.string().trim().min(1).max(200),
  name_en: optText(200),
  description_cs: z.string().trim().max(5000).default(''),
  description_en: z.string().trim().max(5000).default(''),
  price_czk: z.coerce.number().min(0).max(1_000_000),
  image_url: optText(1000),
  category: z.enum(MERCH_CATEGORIES).default('other'),
  active: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(-10000).max(10000).default(0),
});

export const merchVariantInput = z.object({
  item_id: z.string().uuid(),
  size: optText(60),
  color: optText(60),
  stock_qty: z.coerce.number().int().min(0).max(100000),
  active: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(-10000).max(10000).default(0),
});

export const merchOrderInput = z.object({
  name: z.string().trim().min(2).max(200),
  email: z.string().trim().email().max(320),
  note: z.string().trim().max(2000).optional().default(''),
  lang: z.enum(['cs', 'en']).default('cs'),
  coupon: z.string().trim().max(40).optional().default(''),
  voucher: z.string().trim().max(40).optional().default(''),
  items: z
    .array(z.object({ variant_id: z.string().uuid(), qty: z.coerce.number().int().min(1).max(50) }))
    .min(1)
    .max(30),
});

export const merchPosInput = z.object({
  method: z.enum(['cash', 'qr_pos']),
  coupon: z.string().trim().max(40).optional().default(''),
  voucher: z.string().trim().max(40).optional().default(''),
  items: merchOrderInput.shape.items,
});

export const merchCouponInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,40}$/),
  description: optText(300),
  discount_type: z.enum(['percent', 'fixed']),
  discount_value: z.coerce.number().positive().max(1_000_000),
  min_order_czk: z.coerce.number().min(0).max(1_000_000).default(0),
  valid_from: optText(40),
  valid_until: optText(40),
  max_uses: z.preprocess((v) => (v === '' || v == null ? null : v), z.coerce.number().int().min(1).max(1_000_000).nullable()),
  active: z.boolean().default(true),
}).refine((c) => c.discount_type !== 'percent' || c.discount_value <= 100);

export type MerchCouponRow = {
  id: string;
  code: string;
  description: string | null;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  min_order_czk: number;
  valid_from: string | null;
  valid_until: string | null;
  max_uses: number | null;
  used_count: number;
  active: boolean;
};

/** Výpočet slevy – shodný s SQL funkcí merch_create_order. */
export function couponDiscount(c: Pick<MerchCouponRow, 'discount_type' | 'discount_value'>, subtotal: number) {
  const d = c.discount_type === 'percent' ? Math.round(subtotal * Number(c.discount_value)) / 100 : Math.min(Number(c.discount_value), subtotal);
  return Math.max(0, Math.round(d * 100) / 100);
}

/** Zpráva pro příjemce v QR platbě. */
export function merchPaymentMessage(vs: string) {
  return `Pupen merch ${vs}`;
}
