import { getServerSupabase } from '@/lib/supabase-server';
import { effectiveVoucherStatus, normalizeVoucherCode, type GiftVoucherRow, type VoucherApplyResult } from '@/lib/promo/vouchers';

export async function findVoucher(code: string) {
  const c = normalizeVoucherCode(code);
  if (c.length < 6) return null;
  const res = await getServerSupabase().from('gift_vouchers').select('*').eq('code', c).maybeSingle();
  if (res.error) throw res.error;
  return (res.data as GiftVoucherRow | null) || null;
}

/** Ověří, že poukaz jde uplatnit; vrací kód chyby nebo null. */
export async function checkVoucherUsable(code: string) {
  const v = await findVoucher(code);
  if (!v) return { voucher: null, error: 'VOUCHER_INVALID' as const };
  const status = effectiveVoucherStatus(v);
  if (status === 'expired') return { voucher: v, error: 'VOUCHER_EXPIRED' as const };
  if (status !== 'active') return { voucher: v, error: 'VOUCHER_INVALID' as const };
  return { voucher: v, error: null };
}

/** Atomický odečet zůstatku z objednávky (DB funkce gift_voucher_apply). */
export async function applyVoucherToOrder(code: string, orderId: string, channel: 'eshop' | 'pos', actor?: string | null) {
  const res = await getServerSupabase().rpc('gift_voucher_apply', {
    p_code: normalizeVoucherCode(code),
    p_order_id: orderId,
    p_channel: channel,
    p_actor: actor || null,
  });
  if (res.error) throw new Error(res.error.message);
  const d = res.data as VoucherApplyResult;
  return { amount: Number(d.amount), balance: Number(d.balance), total: Number(d.total), paid: !!d.paid };
}
