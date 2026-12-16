import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { packetaWidgetKey } from '@/lib/packeta';
import { paymentsConfig } from '@/lib/payments-server';
import { rateLimit } from '@/lib/rate-limit';
import { ORDER_TOKEN_RE } from '@/lib/shop-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ point_id: z.string().regex(/^\d{1,12}$/), point_name: z.string().trim().min(2).max(200) });

/** Volba výdejního místa před zaplacením; přepravné se k objednávce přičte jen jednou. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const config = await paymentsConfig();
    if (!config.packeta || !packetaWidgetKey() || !ORDER_TOKEN_RE.test(token)) return jsonError('not_found', 404);
    if (!rateLimit(`delivery:${getClientIp(req.headers) ?? 'unknown'}`, 20, 600_000).ok) return jsonError('rate_limited', 429);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const db = getServerSupabase();
    const { data: order } = await db.from('shop_orders').select('id, status, total, shipping_czk, channel').eq('token', token).maybeSingle();
    if (!order || order.channel !== 'web' || order.status !== 'new') return jsonError('conflict', 409);
    const fee = order.shipping_czk || config.shipping_czk;
    const { data, error } = await db
      .from('shop_orders')
      .update({ packeta_point_id: parsed.data.point_id, packeta_point_name: parsed.data.point_name, shipping_czk: fee, total: order.total - order.shipping_czk + fee })
      .eq('id', order.id).eq('status', 'new').eq('total', order.total)
      .select('id');
    if (error) throw error;
    return data?.length ? NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS }) : jsonError('conflict', 409);
  } catch (error) {
    console.error('[shop/delivery]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
