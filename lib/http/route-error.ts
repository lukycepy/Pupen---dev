import { NextResponse } from 'next/server';

/** Doménové chybové kódy (z API i z SQL funkcí přes RAISE EXCEPTION) → HTTP status. */
const CODE_STATUS: Record<string, number> = {
  Unauthorized: 401,
  Forbidden: 403,
  NOT_FOUND: 404,
  SHIFT_NOT_FOUND: 404,
  SWAP_NOT_FOUND: 404,
  ROADMAP_ITEM_NOT_FOUND: 404,
  SHIFT_FULL: 409,
  CLOAKROOM_BUSY: 409,
  CLOAKROOM_DISABLED: 409,
  QUESTIONS_DISABLED: 409,
  SEATING_DISABLED: 409,
  SEAT_TAKEN: 409,
  TABLE_UNAVAILABLE: 409,
  TABLE_NUMBER_TAKEN: 409,
  MENTOR_FULL: 409,
  MENTOR_NOT_APPROVED: 409,
  ALREADY_REGISTERED: 409,
  CHALLENGE_CLOSED: 409,
  CHALLENGE_LIMIT: 409,
  SHIFT_ALREADY_ASSIGNED: 409,
  SWAP_NOT_OPEN: 409,
  SWAP_OWN: 409,
  SWAP_NOT_FOR_YOU: 403,
  SWAP_ASSIGNMENT_INVALID: 409,
  ROADMAP_ITEM_ALREADY_DONE: 409,
  ALREADY_MEMBER: 409,
  ALREADY_PENDING: 409,
  CATEGORY_NOT_EMPTY: 409,
  REWARD_NOT_FOUND: 404,
  REWARD_OUT_OF_STOCK: 409,
  NOT_ENOUGH_POINTS: 409,
  MERCH_ORDER_NOT_FOUND: 404,
  MERCH_OUT_OF_STOCK: 409,
  MERCH_VARIANT_UNAVAILABLE: 409,
  MERCH_ORDER_CANCELLED: 409,
  MERCH_COUPON_INVALID: 409,
  MERCH_COUPON_EXHAUSTED: 409,
  MERCH_COUPON_MIN_ORDER: 409,
  VOUCHER_INVALID: 409,
  VOUCHER_EXPIRED: 409,
  VOUCHER_ALREADY_APPLIED: 409,
  VOUCHER_ORDER_NOT_PAYABLE: 409,
  VOUCHER_NOTHING_TO_PAY: 409,
  WEBHOOK_URL_INVALID: 400,
};

/** Kód chyby: vlastní Error(message) nebo PostgREST chyba z RAISE EXCEPTION ('SHIFT_FULL' apod.). */
export function errorCode(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : String((error as { message?: unknown } | null)?.message ?? error ?? 'Error');
  const known = Object.keys(CODE_STATUS).find((k) => raw === k || raw.includes(k));
  return known || raw || 'Error';
}

export function routeError(error: unknown, fallbackStatus = 500) {
  const code = errorCode(error);
  const status = CODE_STATUS[code] ?? (/^[A-Z_]+$/.test(code) ? 400 : fallbackStatus);
  if (status >= 500) console.error('[api]', code);
  return NextResponse.json({ error: code }, { status });
}

export function badRequest(code: string) {
  return NextResponse.json({ error: code }, { status: 400 });
}

export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
