import { z } from 'zod';
import { uuidSchema } from '@/lib/admin-content-server';
import { INV_CATEGORIES, INV_OWNERS, INV_STATUSES, LOG_KINDS } from '@/lib/inventory';

const text = (max: number) => z.string().trim().max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const money = z.number().int().min(0).max(10_000_000);
const link = z.union([z.literal(''), z.string().url().max(500).regex(/^https?:\/\//)]);

export const itemSchema = z
  .object({
    name: text(160).min(1),
    category: z.enum(INV_CATEGORIES),
    description: text(2000),
    room: text(40),
    location: text(120),
    owner: z.enum(INV_OWNERS),
    external_lender: text(160),
    external_return_by: date,
    quantity: z.number().int().min(0).max(100_000),
    min_quantity: z.number().int().min(0).max(100_000),
    bundle: text(80),
    accessories: z.array(text(80).min(1)).max(30),
    serial_number: text(120),
    warranty_until: date,
    next_inspection: date,
    invoice_url: link,
    manual_url: link,
    requires_training: z.boolean(),
    is_public: z.boolean(),
    price_member_czk: money,
    price_external_czk: money,
    deposit_czk: money,
    status: z.enum(INV_STATUSES),
  })
  .strict();

export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save_item'), id: uuidSchema.optional(), item: itemSchema }).strict(),
  z.object({ action: z.literal('stock'), id: uuidSchema, delta: z.number().int().min(-100_000).max(100_000) }).strict(),
  z.object({ action: z.literal('audit'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('log'), item_id: uuidSchema.nullable(), kind: z.enum(LOG_KINDS), text: text(1000), cost_czk: money }).strict(),
  z.object({ action: z.literal('resolve'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('wish'), id: uuidSchema.optional(), name: text(160).min(1), note: text(500), price_czk: money, done: z.boolean() }).strict(),
  z.object({ action: z.literal('wish_delete'), id: uuidSchema }).strict(),
  z
    .object({
      action: z.literal('config'),
      config: z.object({ opening_hours_cs: text(500), opening_hours_en: text(500), pickup_location: text(120), iban: text(40), max_active_loans: z.number().int().min(0).max(50) }).strict(),
    })
    .strict(),
  z
    .object({
      action: z.literal('loan'),
      borrower_name: text(160).min(1),
      borrower_email: z.union([z.literal(''), z.string().email().max(200)]),
      event_id: uuidSchema.nullable(),
      from: z.string().datetime({ offset: true }),
      to: z.string().datetime({ offset: true }),
      items: z.array(z.object({ id: uuidSchema, qty: z.number().int().min(1).max(1000) }).strict()).min(1).max(50),
      note: text(1000),
    })
    .strict(),
]);
