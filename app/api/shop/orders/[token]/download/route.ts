import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { DIGITAL_BUCKET, ORDER_TOKEN_RE, loadOrders } from '@/lib/shop-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Stažení digitálního produktu ze zaplacené objednávky (SHP-036); tajný token objednávky, odkaz platí 60 s. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!rateLimit(`shop-dl:${getClientIp(req.headers) ?? 'unknown'}`, 30, 60_000).ok) return jsonError('rate_limited', 429);
  const { token } = await params;
  const product = new URL(req.url).searchParams.get('product') ?? '';
  if (!ORDER_TOKEN_RE.test(token) || !uuidSchema.safeParse(product).success) return jsonError('not_found', 404);
  try {
    const [order] = await loadOrders({ token });
    if (!order || !['paid', 'ready', 'issued'].includes(order.status) || !order.items.some((i) => i.product_id === product)) return jsonError('not_found', 404);
    const db = getServerSupabase();
    const { data } = await db.from('shop_products').select('digital_path').eq('id', product).maybeSingle();
    if (!data?.digital_path) return jsonError('not_found', 404);
    const signed = await db.storage.from(DIGITAL_BUCKET).createSignedUrl(data.digital_path as string, 60, { download: true });
    if (signed.error) throw signed.error;
    return NextResponse.redirect(signed.data.signedUrl);
  } catch (error) {
    console.error('[shop/download]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
