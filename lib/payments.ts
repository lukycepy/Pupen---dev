import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Stripe Checkout přes REST (bez SDK) a ověření webhooku (SEC-051). Bez STRIPE_SECRET_KEY a STRIPE_WEBHOOK_SECRET
 * je brána vypnutá. Brána si účtuje poplatek z každé platby.
 */
export const stripeConfigured = () => !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_WEBHOOK_SECRET;

/** Podpis `t=…,v1=…`: HMAC-SHA256 z „t.tělo“, nejvýš 5 minut starý. */
export function verifyStripeSignature(payload: string, header: string | null, secret: string, now = Date.now()): boolean {
  if (!header || !secret) return false;
  const parts = header.split(',').map((p) => p.split('='));
  const stamp = parts.find(([k]) => k === 't')?.[1];
  if (!stamp || Math.abs(now / 1000 - Number(stamp)) > 300) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${stamp}.${payload}`).digest('hex'));
  return parts.some(([k, v]) => k === 'v1' && v?.length === expected.length && timingSafeEqual(Buffer.from(v), expected));
}

async function stripe<T>(path: string, body?: URLSearchParams): Promise<T> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Stripe HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function createCheckout(o: { amountCzk: number; label: string; kind: 'order' | 'registration'; refId: string; returnUrl: string; email?: string }) {
  const body = new URLSearchParams({
    mode: 'payment',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'czk',
    'line_items[0][price_data][unit_amount]': String(Math.round(o.amountCzk * 100)),
    'line_items[0][price_data][product_data][name]': o.label.slice(0, 200),
    success_url: o.returnUrl,
    cancel_url: o.returnUrl,
    'metadata[kind]': o.kind,
    'metadata[ref]': o.refId,
  });
  if (o.email) body.set('customer_email', o.email);
  return stripe<{ id: string; url: string }>('checkout/sessions', body);
}

/** Poplatek brány v Kč; null, když ho Stripe ještě nezná. */
export async function stripeFee(paymentIntent: string): Promise<number | null> {
  const pi = await stripe<{ latest_charge?: { balance_transaction?: { fee?: number; currency?: string } } }>(`payment_intents/${encodeURIComponent(paymentIntent)}?expand[]=latest_charge.balance_transaction`);
  const tx = pi.latest_charge?.balance_transaction;
  return tx?.currency === 'czk' && typeof tx.fee === 'number' ? tx.fee / 100 : null;
}
