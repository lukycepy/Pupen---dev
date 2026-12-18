import { z } from 'zod';
import { uuidSchema } from '@/lib/admin-content-server';
import { SHOP_CATEGORIES, SHOP_LABELS } from '@/lib/shop';

const text = (max: number) => z.string().trim().max(max);
const price = z.number().int().min(0).max(100_000);
const when = z.string().datetime({ offset: true }).nullable();
const id = uuidSchema.optional();
const image = z.string().url().max(600).regex(/^https?:\/\//);

export const productSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,60}$/),
    category: z.enum(SHOP_CATEGORIES),
    name_cs: text(160).min(1),
    name_en: text(160),
    description_cs: text(3000),
    description_en: text(3000),
    size_guide_cs: text(2000),
    size_guide_en: text(2000),
    price_czk: price,
    member_price_czk: price.nullable(),
    images: z.array(image).max(8),
    labels: z.array(z.enum(SHOP_LABELS)).max(4),
    members_only: z.boolean(),
    preorder_wave: text(60),
    preorder_until: when,
    limited_until: when,
    related: z.array(uuidSchema).max(8),
    bundle_items: z.array(z.object({ product_id: uuidSchema, qty: z.number().int().min(1).max(10) }).strict()).max(10),
    active: z.boolean(),
  })
  .strict();

export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('product'), id, row: productSchema }).strict(),
  z.object({ action: z.literal('product_trash'), id }).strict(),
  z.object({ action: z.literal('product_restore'), id }).strict(),
  z.object({ action: z.literal('variant'), id, row: z.object({ product_id: uuidSchema, label: text(80).min(1), stock: z.number().int().min(0).max(100_000), min_stock: z.number().int().min(0).max(100_000), inv_item_id: uuidSchema.nullable(), active: z.boolean(), sort: z.number().int().min(0).max(999) }).strict() }).strict(),
  z.object({ action: z.literal('order'), id: uuidSchema, to: z.enum(['paid', 'ready', 'issued', 'cancelled']) }).strict(),
  z.object({ action: z.literal('order_note'), id: uuidSchema, internal_note: text(1000) }).strict(),
  z.object({ action: z.literal('return'), id: uuidSchema, item_id: uuidSchema, qty: z.number().int().min(1).max(100), new_variant: uuidSchema.nullable() }).strict(),
  z.object({ action: z.literal('pos'), member: z.boolean().optional(), payment: z.enum(['cash', 'qr']), tip: z.number().int().min(0).max(10000), items: z.array(z.object({ product_id: uuidSchema, qty: z.number().int().min(1).max(100), variants: z.array(uuidSchema).max(10) }).strict()).min(1).max(40) }).strict(),
  z.object({ action: z.literal('code'), code: z.string().regex(/^[A-Z0-9-]{4,30}$/), row: z.object({ kind: z.enum(['percent', 'fixed']), value: z.number().int().min(1).max(100_000), max_uses: z.number().int().min(1).max(100_000).nullable(), valid_from: when, valid_until: when, active: z.boolean() }).strict() }).strict(),
  z.object({ action: z.literal('vouchers'), count: z.number().int().min(1).max(200), value: z.number().int().min(50).max(5000), valid_until: when }).strict(),
  z.object({ action: z.literal('loyalty'), hour_value: z.number().int().min(0).max(1000) }).strict(),
  z.object({ action: z.literal('code_toggle'), code: z.string().max(30), active: z.boolean() }).strict(),
  z.object({ action: z.literal('design'), id, row: z.object({ title: text(120).min(1), image: z.union([z.literal(''), image]), active: z.boolean() }).strict() }).strict(),
  z
    .object({
      action: z.literal('config'),
      config: z.object({ open: z.boolean(), closed_cs: text(500), closed_en: text(500), iban: text(40), expire_days: z.number().int().min(1).max(60), pickup_location: text(120), pickup_slots: z.array(text(120).min(1)).max(20), admin_emails: z.array(z.string().email()).max(5), cash_account_id: uuidSchema.nullable(), terms_cs: text(10000), terms_en: text(10000) }).strict(),
    })
    .strict(),
]);
