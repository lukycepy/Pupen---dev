import { NextResponse } from 'next/server';
import { routeError } from '@/lib/http/route-error';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { publicVoucherView, voucherDeduction } from '@/lib/promo/vouchers';
import { checkVoucherUsable } from '@/lib/promo/vouchers-server';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/merch/voucher { code, payable } – ověření zůstatku dárkového poukazu (bez odečtu). */
export async function POST(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'eshop');
  if (moduleBlocked) return moduleBlocked;

  try {
    const rl = await rateLimit({ bucket: 'merch_voucher', key: getClientIp(req) || 'unknown', windowMs: 10 * 60_000, max: 20 });
    if (!rl.ok) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429 });
    const body = (await req.json().catch(() => ({}))) as { code?: unknown; payable?: unknown };
    const { voucher, error } = await checkVoucherUsable(String(body.code || ''));
    if (error || !voucher) return NextResponse.json({ ok: false, error });
    const view = publicVoucherView(voucher);
    return NextResponse.json({ ok: true, ...view, deduction: voucherDeduction(view.balance, Number(body.payable) || 0) });
  } catch (e) {
    return routeError(e);
  }
}
