import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { stripeConfigured, verifyStripeSignature } from '@/lib/payments';
import { settlePayment } from '@/lib/payments-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Event = { type?: string; data?: { object?: { id?: string; payment_status?: string; amount_total?: number; currency?: string; payment_intent?: string } } };

/** Webhook Stripe: jen s platným podpisem; chyba zpracování vrací 500, aby to Stripe zopakoval. */
export async function POST(req: Request) {
  if (!stripeConfigured()) return jsonError('not_found', 404);
  const payload = await req.text();
  if (payload.length > 200_000 || !verifyStripeSignature(payload, req.headers.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET!)) return jsonError('invalid', 400);
  try {
    const event = JSON.parse(payload) as Event;
    const s = event.data?.object;
    const paid = (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') && s?.payment_status === 'paid';
    if (paid && s?.id && s.currency === 'czk') await settlePayment(s.id, (s.amount_total ?? 0) / 100, s.payment_intent ?? '');
    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('[payments/webhook]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
