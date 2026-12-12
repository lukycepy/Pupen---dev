import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { MERCH_ORDER_STATUSES, merchCouponInput, merchItemInput, merchPosInput, merchVariantInput, merchPaymentMessage, type MerchOrderStatus } from '@/lib/merch';
import { sendMerchStatusEmail } from '@/lib/merch/server';
import { generateVoucherCode, voucherCreateInput } from '@/lib/promo/vouchers';
import { applyVoucherToOrder, checkVoucherUsable } from '@/lib/promo/vouchers-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/merch – produkty s variantami a posledních 500 objednávek s položkami. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'merch', 'view');
    const supabase = getServerSupabase();
    const [items, variants, orders, coupons, vouchers] = await Promise.all([
      supabase.from('merch_items').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
      supabase.from('merch_variants').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
      supabase.from('merch_orders').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('discount_coupons').select('*').order('created_at', { ascending: false }),
      supabase.from('gift_vouchers').select('*').order('created_at', { ascending: false }).limit(1000),
    ]);
    for (const r of [items, variants, orders, coupons, vouchers]) if (r.error) throw r.error;
    const orderIds = (orders.data || []).map((o) => o.id);
    const orderItems = orderIds.length ? await supabase.from('merch_order_items').select('*').in('order_id', orderIds) : { data: [], error: null };
    if (orderItems.error) throw orderItems.error;
    return NextResponse.json({ ok: true, items: items.data, variants: variants.data, orders: orders.data, coupons: coupons.data, vouchers: vouchers.data, orderItems: orderItems.data });
  } catch (e) {
    return routeError(e);
  }
}

export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'merch', 'edit');
    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    const supabase = getServerSupabase();
    const actor = user.email || null;
    const now = new Date().toISOString();
    const audit = (a: string, targetId: string, details?: unknown) => writeAdminAudit({ adminEmail: actor, action: a, targetId, details });

    switch (String(body.action || '')) {
      case 'item_save': {
        const parsed = merchItemInput.safeParse(body.item);
        if (!parsed.success) return badRequest('INVALID_INPUT');
        const id = isUuid(body.id) ? body.id : null;
        const res = id
          ? await supabase.from('merch_items').update({ ...parsed.data, updated_at: now }).eq('id', id).select('*').maybeSingle()
          : await supabase.from('merch_items').insert([parsed.data]).select('*').single();
        if (res.error) throw res.error;
        if (!res.data) throw new Error('NOT_FOUND');
        await audit(id ? 'MERCH_ITEM_UPDATE' : 'MERCH_ITEM_CREATE', res.data.id, { name: res.data.name_cs });
        return NextResponse.json({ ok: true, item: res.data });
      }
      case 'item_delete': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const del = await supabase.from('merch_items').delete().eq('id', body.id).select('id, name_cs');
        if (del.error) throw del.error;
        if (!del.data?.length) throw new Error('NOT_FOUND');
        await audit('MERCH_ITEM_DELETE', String(body.id), { name: del.data[0].name_cs });
        return NextResponse.json({ ok: true });
      }
      case 'variant_save': {
        const parsed = merchVariantInput.safeParse(body.variant);
        if (!parsed.success) return badRequest('INVALID_INPUT');
        const id = isUuid(body.id) ? body.id : null;
        const res = id
          ? await supabase.from('merch_variants').update({ ...parsed.data, updated_at: now }).eq('id', id).select('*').maybeSingle()
          : await supabase.from('merch_variants').insert([parsed.data]).select('*').single();
        if (res.error) throw res.error;
        if (!res.data) throw new Error('NOT_FOUND');
        await audit(id ? 'MERCH_VARIANT_UPDATE' : 'MERCH_VARIANT_CREATE', res.data.id, { itemId: res.data.item_id, stock: res.data.stock_qty });
        return NextResponse.json({ ok: true, variant: res.data });
      }
      case 'variant_delete': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const del = await supabase.from('merch_variants').delete().eq('id', body.id).select('id, item_id');
        if (del.error) throw del.error;
        if (!del.data?.length) throw new Error('NOT_FOUND');
        await audit('MERCH_VARIANT_DELETE', String(body.id), { itemId: del.data[0].item_id });
        return NextResponse.json({ ok: true });
      }
      case 'coupon_save': {
        const parsed = merchCouponInput.safeParse(body.coupon);
        if (!parsed.success) return badRequest('INVALID_INPUT');
        const row = { ...parsed.data, valid_from: parsed.data.valid_from || null, valid_until: parsed.data.valid_until || null };
        const id = isUuid(body.id) ? body.id : null;
        const res = id
          ? await supabase.from('discount_coupons').update({ ...row, updated_at: now }).eq('id', id).select('*').maybeSingle()
          : await supabase.from('discount_coupons').insert([row]).select('*').single();
        if (res.error) throw res.error;
        if (!res.data) throw new Error('NOT_FOUND');
        await audit(id ? 'MERCH_COUPON_UPDATE' : 'MERCH_COUPON_CREATE', res.data.id, { code: res.data.code });
        return NextResponse.json({ ok: true, coupon: res.data });
      }
      case 'coupon_delete': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const del = await supabase.from('discount_coupons').delete().eq('id', body.id).select('id, code');
        if (del.error) throw del.error;
        if (!del.data?.length) throw new Error('NOT_FOUND');
        await audit('MERCH_COUPON_DELETE', String(body.id), { code: del.data[0].code });
        return NextResponse.json({ ok: true });
      }
      case 'voucher_create': {
        const parsed = voucherCreateInput.safeParse(body.voucher);
        if (!parsed.success) return badRequest('INVALID_INPUT');
        const v = parsed.data;
        const validUntil = v.valid_until ? new Date(v.valid_until) : null;
        if (validUntil && !Number.isFinite(validUntil.getTime())) return badRequest('INVALID_INPUT');
        const rows = Array.from({ length: v.count }, () => ({
          code: generateVoucherCode(),
          initial_amount: v.amount,
          balance: v.amount,
          valid_until: validUntil ? validUntil.toISOString() : null,
          recipient_name: v.recipient_name,
          note: v.note,
          issued_by_email: actor,
        }));
        const ins = await supabase.from('gift_vouchers').insert(rows).select('*');
        if (ins.error) throw ins.error;
        await audit('MERCH_VOUCHER_CREATE', String(ins.data?.[0]?.id || ''), { count: v.count, amount: v.amount });
        return NextResponse.json({ ok: true, vouchers: ins.data });
      }
      case 'voucher_cancel': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const upd = await supabase
          .from('gift_vouchers')
          .update({ status: 'cancelled', cancelled_at: now, cancelled_by_email: actor, updated_at: now })
          .eq('id', body.id)
          .eq('status', 'active')
          .select('id, code, balance')
          .maybeSingle();
        if (upd.error) throw upd.error;
        if (!upd.data) throw new Error('NOT_FOUND');
        await audit('MERCH_VOUCHER_CANCEL', String(body.id), { code: upd.data.code, balance: upd.data.balance });
        return NextResponse.json({ ok: true });
      }
      case 'pos_order': {
        const parsed = merchPosInput.safeParse(body);
        if (!parsed.success) return badRequest('INVALID_INPUT');
        if (parsed.data.voucher) {
          const check = await checkVoucherUsable(parsed.data.voucher);
          if (check.error) return NextResponse.json({ error: check.error }, { status: 409 });
        }
        const lang = body.lang === 'en' ? 'en' : 'cs';
        const res = await supabase.rpc('merch_create_order', {
          p_customer_name: 'Pokladna (POS)',
          p_customer_email: 'pos@pupen.org',
          p_note: parsed.data.method === 'cash' ? 'POS – hotově' : 'POS – QR platba',
          p_user_id: null,
          p_lang: lang,
          p_items: parsed.data.items,
          p_coupon_code: parsed.data.coupon || null,
          // S poukazem zakládáme nejdřív nezaplacenou objednávku, hotovost se uzavře až po odečtu zůstatku.
          p_payment_method: parsed.data.voucher ? 'qr_pos' : parsed.data.method,
          p_actor: actor,
        });
        if (res.error) throw new Error(res.error.message);
        const o = res.data as { id: string; variable_symbol: string; pickup_code: string; total_czk: number; discount_czk: number };
        let voucher = 0;
        if (parsed.data.voucher) {
          const applied = await applyVoucherToOrder(parsed.data.voucher, o.id, 'pos', actor);
          voucher = applied.amount;
          o.total_czk = applied.total;
          if (parsed.data.method === 'cash') {
            const fix = await supabase.from('merch_orders').update({ payment_method: 'cash', note: 'POS – hotově' }).eq('id', o.id);
            if (fix.error) throw fix.error;
            const st = await supabase.rpc('merch_set_order_status', { p_order_id: o.id, p_status: 'picked_up', p_actor: actor, p_paid_amount: applied.total });
            if (st.error) throw new Error(st.error.message);
          }
        }
        await audit('MERCH_POS_ORDER', o.id, { method: parsed.data.method, total: o.total_czk, voucher });
        return NextResponse.json({ ok: true, order: { id: o.id, vs: o.variable_symbol, pickupCode: o.pickup_code, total: Number(o.total_czk), discount: Number(o.discount_czk), voucher, message: merchPaymentMessage(o.variable_symbol) } });
      }
      case 'order_status': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const status = String(body.status || '') as MerchOrderStatus;
        if (!MERCH_ORDER_STATUSES.includes(status)) return badRequest('MERCH_INVALID_STATUS');
        const res = await supabase.rpc('merch_set_order_status', { p_order_id: body.id, p_status: status, p_actor: actor });
        if (res.error) throw new Error(res.error.message);
        await audit('MERCH_ORDER_STATUS', String(body.id), { status });
        if (body.notify === true && (status === 'paid' || status === 'ready_for_pickup')) {
          await sendMerchStatusEmail(String(body.id)).catch(() => {});
        }
        return NextResponse.json({ ok: true, order: res.data });
      }
      default:
        return badRequest('UNKNOWN_ACTION');
    }
  } catch (e) {
    return routeError(e);
  }
}
