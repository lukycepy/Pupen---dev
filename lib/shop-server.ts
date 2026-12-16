import { randomBytes } from 'node:crypto';
import { mailPaidTickets } from '@/lib/shop-tickets';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { DEFAULT_SHOP_CONFIG, type Order, type ShopConfig } from '@/lib/shop';
import { getServerSupabase } from '@/lib/supabase-server';

export const SHOP_CONFIG_KEY = 'shop.config';
export const DIGITAL_BUCKET = 'shop-digital';
export const ORDER_TOKEN_RE = /^[a-f0-9]{64}$/;

export async function loadShopConfig(): Promise<ShopConfig> {
  const { data, error } = await getServerSupabase().from('site_settings').select('value').eq('key', SHOP_CONFIG_KEY).maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_SHOP_CONFIG, ...((data?.value as Partial<ShopConfig> | null) ?? {}) };
}

export async function loadOrders(filter: { id?: string; token?: string; userId?: string } = {}): Promise<Order[]> {
  let q = getServerSupabase().from('shop_orders').select('*, shop_order_items(*)').order('created_at', { ascending: false }).limit(1000);
  if (filter.id) q = q.eq('id', filter.id);
  if (filter.token) q = q.eq('token', filter.token);
  if (filter.userId) q = q.eq('user_id', filter.userId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((row) => {
    const { shop_order_items, ...order } = row as Record<string, unknown> & { shop_order_items: Order['items'] };
    return { ...(order as unknown as Order), items: shop_order_items ?? [] };
  });
}

export const newCode = () => `PUPEN-${randomBytes(5).toString('hex').toUpperCase()}`;

/** Poukazy koupené v objednávce vzniknou až po zaplacení (SHP-031). Opakované volání nic nepřidá. */
async function issueVouchers(order: Order) {
  const db = getServerSupabase();
  const vouchers = await db.from('shop_products').select('id').eq('category', 'voucher');
  if (vouchers.error) throw vouchers.error;
  const ids = new Set(vouchers.data.map((v) => v.id as string));
  const lines = order.items.filter((i) => i.product_id && ids.has(i.product_id));
  if (!lines.length) return;
  const existing = await db.from('shop_codes').select('code').eq('order_id', order.id).limit(1);
  if (existing.error) throw existing.error;
  if (existing.data.length) return;
  const full = await db.from('shop_order_items').select('qty, unit_price, recipient, message').in('id', lines.map((l) => l.id));
  if (full.error) throw full.error;
  const rows = full.data.flatMap((l) =>
    Array.from({ length: l.qty as number }, () => ({ code: newCode(), kind: 'voucher', value: l.unit_price, balance: l.unit_price, recipient: l.recipient, message: l.message, order_id: order.id, valid_until: new Date(Date.now() + 365 * 86_400_000).toISOString() })),
  );
  const { error } = await db.from('shop_codes').insert(rows);
  if (error) throw error;
}

export async function mailOrder(order: Order, kind: 'created' | 'paid' | 'ready' | 'cancelled'): Promise<boolean> {
  if (!order.email) return false;
  try {
    const t = (await getDictionary('cs')).shopPage.mail;
    const text = [t[kind], '', ...order.items.map((i) => `• ${i.qty}× ${i.name}`), '', fmt(t.total, { total: order.total, number: order.number }), `${getPublicBaseUrl()}/cs/eshop/objednavka/${order.token}`].join('\n');
    await sendMail({ to: [order.email], subject: fmt(t.subject, { number: order.number }), text });
    return true;
  } catch (error) {
    console.error('[shop] e-mail:', error instanceof Error ? error.message : error);
    return false;
  }
}

/** Zaplaceno (párování VS, ruční potvrzení, pokladna). false = objednávka už na platbu nečekala. */
export async function markOrderPaid(id: string): Promise<boolean> {
  const { data, error } = await getServerSupabase().from('shop_orders').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('id', id).in('status', ['new', 'ready']).is('paid_at', null).select('id');
  if (error) throw error;
  if (!data?.length) return false;
  const [order] = await loadOrders({ id });
  await issueVouchers(order);
  await mailPaidTickets(id);
  if (order.channel === 'web') await mailOrder(order, 'paid');
  return true;
}

export function shopErrorCode(message: string): string | null {
  return ['out_of_stock', 'unavailable', 'members_only', 'invalid_coupon', 'invalid_voucher', 'invalid_input'].find((c) => message.includes(c)) ?? null;
}
