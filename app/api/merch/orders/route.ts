import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { getBearerToken, requireUser } from '@/lib/server-auth';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { badRequest, routeError } from '@/lib/http/route-error';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { merchOrderInput, merchPaymentMessage } from '@/lib/merch';
import { sendMerchOrderConfirmation } from '@/lib/merch/server';
import { applyVoucherToOrder, checkVoucherUsable } from '@/lib/promo/vouchers-server';
import { dispatchWebhookEvent } from '@/lib/integrations/webhooks';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/merch/orders – objednávka bez nutnosti přihlášení; sklad se odečte atomicky v DB. */
export async function POST(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'eshop');
  if (moduleBlocked) return moduleBlocked;

  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const ip = getClientIp(req) || 'unknown';
    const rl = await rateLimit({ bucket: 'merch_order', key: ip, windowMs: 10 * 60_000, max: 8 });
    if (!rl.ok) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429 });

    const parsed = merchOrderInput.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return badRequest('INVALID_INPUT');
    const input = parsed.data;

    let userId: string | null = null;
    if (getBearerToken(req)) {
      try {
        userId = (await requireUser(req)).id;
      } catch {
        userId = null;
      }
    }

    // Poukaz ověříme předem, ať objednávku nezaložíme s neplatným kódem.
    if (input.voucher) {
      const check = await checkVoucherUsable(input.voucher);
      if (check.error) return NextResponse.json({ error: check.error }, { status: 409 });
    }

    const supabase = getServerSupabase();
    const res = await supabase.rpc('merch_create_order', {
      p_customer_name: input.name,
      p_customer_email: input.email,
      p_note: input.note || null,
      p_user_id: userId,
      p_lang: input.lang,
      p_items: input.items,
      p_coupon_code: input.coupon || null,
      p_payment_method: 'bank_transfer',
    });
    if (res.error) throw new Error(res.error.message);
    const order = res.data as { id: string; variable_symbol: string; pickup_code: string; total_czk: number };
    let voucherAmount = 0;
    let voucherError: string | null = null;
    if (input.voucher) {
      try {
        const applied = await applyVoucherToOrder(input.voucher, order.id, 'eshop', input.email);
        voucherAmount = applied.amount;
        order.total_czk = applied.total;
      } catch (err) {
        voucherError = err instanceof Error ? err.message : 'VOUCHER_INVALID';
      }
    }

    await sendMerchOrderConfirmation(order.id).catch((err) => console.error('[merch] confirmation email', err instanceof Error ? err.message : err));
    void dispatchWebhookEvent('ticket.order', order.id, { kind: 'merch', orderId: order.id, total: Number(order.total_czk) }).catch(() => {});

    return NextResponse.json({
      ok: true,
      order: {
        id: order.id,
        vs: order.variable_symbol,
        pickupCode: order.pickup_code,
        total: Number(order.total_czk),
        voucher: voucherAmount,
        voucherError,
        message: merchPaymentMessage(order.variable_symbol),
      },
    });
  } catch (e) {
    return routeError(e);
  }
}
