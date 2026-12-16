import { z } from 'zod';
import { uuidSchema } from '@/lib/admin-content-server';
import { FIN_CATEGORIES } from '@/lib/finance';

const text = (max: number) => z.string().trim().max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const amount = z.number().min(0).max(100_000_000).multipleOf(0.01);
const positive = amount.refine((n) => n > 0);
const signed = z.number().min(-100_000_000).max(100_000_000).multipleOf(0.01).refine((n) => n !== 0);
const vs = z.string().regex(/^\d{0,10}$/);
const category = z.enum(FIN_CATEGORIES);
const ref = uuidSchema.nullable();
const id = uuidSchema.optional();

const classification = {
  activity: z.enum(['main', 'side']),
  category,
  project: text(80),
  event_id: ref,
  grant_id: ref,
  eligible: z.boolean(),
  collection_id: ref,
  donation: z.enum(['money', 'in_kind', 'sponsorship']).nullable(),
};

export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('account'), id, row: z.object({ name: text(80).min(1), kind: z.enum(['bank', 'cash']), account_number: text(40), iban: text(40), opening_balance: z.number().min(-100_000_000).max(100_000_000), active: z.boolean() }).strict() }).strict(),
  z.object({ action: z.literal('tx'), row: z.object({ account_id: ref, booked_on: date, amount: signed, description: text(500), counterparty: text(160), vs, ...classification }).strict() }).strict(),
  z.object({ action: z.literal('classify'), id: uuidSchema, row: z.object(classification).strict() }).strict(),
  z.object({ action: z.literal('storno'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('match'), id: uuidSchema, target: z.enum(['registration', 'invoice']), target_id: uuidSchema }).strict(),
  z.object({ action: z.literal('overpay'), id: uuidSchema, to: z.enum(['credit', 'refund']) }).strict(),
  z.object({ action: z.literal('underpaid'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('refund'), registration_id: uuidSchema, to: z.enum(['credit', 'account']), account_id: ref, reason: text(300).min(1) }).strict(),
  z.object({ action: z.literal('credit_apply'), registration_id: uuidSchema }).strict(),
  z
    .object({
      action: z.literal('invoice'),
      id,
      row: z.object({ direction: z.enum(['issued', 'received']), number: text(40).min(1), partner_id: ref, party_name: text(160).min(1), party_email: z.union([z.literal(''), z.string().email().max(200)]), party_ico: text(12), party_account: text(40), description: text(1000), amount: positive, issued_on: date, due_on: date, vs, event_id: ref }).strict(),
    })
    .strict(),
  z.object({ action: z.literal('invoice_status'), id: uuidSchema, status: z.enum(['paid', 'cancelled']), account_id: ref }).strict(),
  z.object({ action: z.literal('invoice_send'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('reimbursement'), id: uuidSchema, decision: z.enum(['approve', 'reject', 'pay', 'settle']), account_id: ref.optional(), settled_amount: amount.optional() }).strict(),
  z.object({ action: z.literal('recurring'), id, row: z.object({ name: text(120).min(1), amount: positive, period: z.enum(['monthly', 'yearly']), category, next_due: date }).strict() }).strict(),
  z.object({ action: z.literal('recurring_book'), id: uuidSchema, account_id: uuidSchema }).strict(),
  z.object({ action: z.literal('budget'), row: z.object({ year: z.number().int().min(2000).max(2100), event_id: ref, category, planned: amount }).strict() }).strict(),
  z.object({ action: z.literal('grant'), id, row: z.object({ name: text(160).min(1), provider: text(120), amount, valid_from: date.nullable(), valid_to: date.nullable() }).strict() }).strict(),
  z.object({ action: z.literal('collection'), id, row: z.object({ title_cs: text(160).min(1), title_en: text(160), description_cs: text(1000), description_en: text(1000), target: positive, is_public: z.boolean() }).strict() }).strict(),
  z.object({ action: z.literal('event_cash'), row: z.object({ event_id: uuidSchema, before_amount: amount, revenue: amount, deposited: amount, ticket_price: amount, unit_cost: amount, note: text(500) }).strict() }).strict(),
  z.object({ action: z.literal('lock'), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), locked: z.boolean() }).strict(),
  z.object({ action: z.literal('config'), config: z.object({ treasurer_emails: z.array(z.string().email()).max(5), chair_user_id: ref, vat_limit: amount, travel_rate: amount, creditor_name: text(70).min(1) }).strict() }).strict(),
]);
