/** Sklad & půjčovna: sdílené typy a výpočty (bez 'use client'). */
export const INV_CATEGORIES = ['equipment', 'consumable', 'game', 'book', 'promo', 'merch', 'key', 'borrowed'] as const;
export type InvCategory = (typeof INV_CATEGORIES)[number];
export const INV_OWNERS = ['pupen', 'fappz', 'external'] as const;
export const INV_STATUSES = ['available', 'service', 'retired'] as const;
export const LOAN_STATUSES = ['requested', 'approved', 'issued', 'returned', 'rejected', 'cancelled'] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];
export const DEPOSIT_STATES = ['none', 'received', 'returned', 'forfeited'] as const;
export const LOG_KINDS = ['fault', 'repair', 'inspection', 'key_handover', 'shortage', 'cleaning', 'stock'] as const;
export type LogKind = (typeof LOG_KINDS)[number];
export const CLEANING_CHECKS = ['trash', 'surfaces', 'dishes', 'windows', 'lights'] as const;

export type InvItem = {
  id: string;
  name: string;
  category: InvCategory;
  description: string;
  room: string;
  location: string;
  owner: (typeof INV_OWNERS)[number];
  external_lender: string;
  external_return_by: string | null;
  quantity: number;
  min_quantity: number;
  bundle: string;
  accessories: string[];
  serial_number: string;
  warranty_until: string | null;
  next_inspection: string | null;
  invoice_url: string;
  manual_url: string;
  requires_training: boolean;
  is_public: boolean;
  price_member_czk: number;
  price_external_czk: number;
  deposit_czk: number;
  status: (typeof INV_STATUSES)[number];
  holder_id: string | null;
  last_audit_at: string | null;
  qr_token: string;
};

/** Co smí vidět půjčující: bez sériových čísel, faktur, lokací v regálech a tokenů. */
export const CATALOG_COLUMNS = 'id, name, category, description, room, quantity, bundle, accessories, manual_url, requires_training, price_member_czk, price_external_czk, deposit_czk';
export type CatalogItem = Pick<InvItem, 'id' | 'name' | 'category' | 'description' | 'room' | 'quantity' | 'bundle' | 'accessories' | 'manual_url' | 'requires_training' | 'price_member_czk' | 'price_external_czk' | 'deposit_czk'> & { available: number | null };

export type Loan = {
  id: string;
  user_id: string | null;
  borrower_name: string;
  borrower_email: string | null;
  event_id: string | null;
  starts_at: string;
  ends_at: string;
  status: LoanStatus;
  note: string;
  fee_czk: number;
  deposit_czk: number;
  deposit_state: (typeof DEPOSIT_STATES)[number];
  vs: string;
  confirmed_at: string | null;
  issued_at: string | null;
  returned_at: string | null;
  items: { item_id: string; name: string; qty: number; accessories: string[]; requires_training: boolean; photo_out: string | null; photo_in: string | null; condition_note: string }[];
};

export type InvConfig = { opening_hours_cs: string; opening_hours_en: string; pickup_location: string; iban: string; max_active_loans: number };
export const DEFAULT_INV_CONFIG: InvConfig = { opening_hours_cs: '', opening_hours_en: '', pickup_location: 'A51', iban: '', max_active_loans: 3 };

/** Počet započatých dní výpůjčky (nejméně 1). */
export const loanDays = (from: string, to: string) => Math.max(1, Math.ceil((Date.parse(to) - Date.parse(from)) / 86_400_000));

/** Půjčovné a kauce (INV-004/008/035): cena za kus a den, členové mají vlastní sazbu. */
export function loanPrice(lines: { qty: number; item: Pick<InvItem, 'price_member_czk' | 'price_external_czk' | 'deposit_czk'> }[], days: number, isMember: boolean) {
  let fee = 0;
  let deposit = 0;
  for (const { qty, item } of lines) {
    fee += (isMember ? item.price_member_czk : item.price_external_czk) * qty * days;
    deposit += item.deposit_czk * qty;
  }
  return { fee, deposit };
}

/** Sloty vyzvednutí a vrácení po 15 minutách (INV-047). */
export const isQuarterHour = (iso: string) => Date.parse(iso) % (15 * 60_000) === 0;

export const isOverdue = (l: Pick<Loan, 'status' | 'ends_at'>, now = Date.now()) => l.status === 'issued' && Date.parse(l.ends_at) < now;

/** Buňka CSV; uvozovky a ochrana proti vzorcům v tabulkovém procesoru. */
export function csvCell(value: unknown): string {
  const text = String(value ?? '');
  return `"${(/^[=+\-@\t]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
}
