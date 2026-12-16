import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { loadOrders } from '@/lib/shop-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Historie mých objednávek (SHP-039); nákupy hosta se stejným ověřeným e-mailem se připojí k účtu (SHP-023). */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (ctx.user.email && ctx.user.email_confirmed_at) {
      // ilike bez zástupných znaků = porovnání bez ohledu na velikost písmen.
      const pattern = ctx.user.email.replace(/[\\%_]/g, '\\$&');
      const { error } = await getServerSupabase().from('shop_orders').update({ user_id: ctx.user.id }).is('user_id', null).ilike('email', pattern);
      if (error) throw error;
    }
    const orders = await loadOrders({ userId: ctx.user.id });
    return NextResponse.json({ items: orders.map((o) => ({ number: o.number, token: o.token, status: o.status, total: o.total, created_at: o.created_at })) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (!(error instanceof Error)) return jsonError('server_error', 500);
    return authErrorResponse(error, 'shop/my');
  }
}
