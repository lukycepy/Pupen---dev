import crypto from 'crypto';
import { z } from 'zod';

export const VOUCHER_STATUSES = ['active', 'redeemed', 'expired', 'cancelled'] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];

export type GiftVoucherRow = {
  id: string;
  code: string;
  initial_amount: number;
  balance: number;
  valid_until: string | null;
  status: VoucherStatus;
  recipient_name: string | null;
  note: string | null;
  issued_by_email: string | null;
  cancelled_at: string | null;
  created_at: string;
};

export type VoucherApplyResult = { amount: number; balance: number; total: number; paid: boolean };

/** Bez zaměnitelných znaků (0/O, 1/I/L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function normalizeVoucherCode(input: unknown) {
  return String(input ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 40);
}

/** Kód ve tvaru PUP-XXXX-XXXX-XXXX (kryptograficky náhodný, ~60 bitů entropie). */
export function generateVoucherCode() {
  const bytes = crypto.randomBytes(12);
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]);
  return `PUP-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export const voucherCodeSchema = z.string().transform(normalizeVoucherCode).pipe(z.string().regex(/^[A-Z0-9-]{6,40}$/));

export const voucherCreateInput = z.object({
  amount: z.coerce.number().positive().max(100_000),
  valid_until: z.preprocess((v) => (v === '' || v == null ? null : v), z.string().max(40).nullable()),
  recipient_name: z.preprocess((v) => (v === '' || v == null ? null : v), z.string().trim().max(200).nullable()),
  note: z.preprocess((v) => (v === '' || v == null ? null : v), z.string().trim().max(500).nullable()),
  count: z.coerce.number().int().min(1).max(50).default(1),
});

/** Efektivní stav – aktivní poukaz po datu platnosti se hlásí jako propadlý. */
export function effectiveVoucherStatus(v: Pick<GiftVoucherRow, 'status' | 'valid_until' | 'balance'>): VoucherStatus {
  if (v.status === 'active' && v.valid_until && Date.parse(v.valid_until) < Date.now()) return 'expired';
  if (v.status === 'active' && Number(v.balance) <= 0) return 'redeemed';
  return v.status;
}

/** Veřejné ověření: vrací jen to, co potřebuje košík (žádné jméno obdarovaného ani poznámky). */
export function publicVoucherView(v: GiftVoucherRow) {
  const status = effectiveVoucherStatus(v);
  return { code: v.code, status, balance: status === 'active' ? Number(v.balance) : 0, validUntil: v.valid_until };
}

/** Kolik z daného zůstatku se odečte z částky k úhradě. */
export function voucherDeduction(balance: number, payable: number) {
  return Math.max(0, Math.min(Number(balance) || 0, Number(payable) || 0));
}

export function voucherShopUrl(code: string, lang: 'cs' | 'en' = 'cs') {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || 'https://pupen.org').replace(/\/+$/, '');
  return `${base}/${lang}/merch?voucher=${encodeURIComponent(code)}`;
}
