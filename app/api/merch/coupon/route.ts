import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSupabase } from '@/lib/supabase-server';
import { routeError } from '@/lib/http/route-error';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { couponDiscount } from '@/lib/merch';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const input = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,40}$/), subtotal: z.coerce.number().min(0).max(10_000_000) });

/** POST /api/merch/coupon – ověření kupónu a výše slevy pro daný mezisoučet (bez spotřebování). */
export async function POST(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'eshop');
  if (moduleBlocked) return moduleBlocked;

  try {
    const rl = await rateLimit({ bucket: 'merch_coupon', key: getClientIp(req) || 'unknown', windowMs: 10 * 60_000, max: 30 });
    if (!rl.ok) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429 });
    const parsed = input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: 'MERCH_COUPON_INVALID' }, { status: 200 });
    const { code, subtotal } = parsed.data;
    const res = await getServerSupabase().from('discount_coupons').select('*').eq('code', code).maybeSingle();
    if (res.error) throw res.error;
    const c = res.data;
    const now = Date.now();
    let error: string | null = null;
    if (!c || !c.active || (c.valid_from && new Date(c.valid_from).getTime() > now) || (c.valid_until && new Date(c.valid_until).getTime() < now)) error = 'MERCH_COUPON_INVALID';
    else if (c.max_uses != null && c.used_count >= c.max_uses) error = 'MERCH_COUPON_EXHAUSTED';
    else if (subtotal < Number(c.min_order_czk)) error = 'MERCH_COUPON_MIN_ORDER';
    if (error || !c) return NextResponse.json({ ok: false, error });
    return NextResponse.json({ ok: true, code: c.code, discount: couponDiscount(c, subtotal) });
  } catch (e) {
    return routeError(e);
  }
}
