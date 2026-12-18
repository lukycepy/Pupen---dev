import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { loadOrders, loadShopConfig, mailOrder, markOrderPaid, newCode, SHOP_CONFIG_KEY, shopErrorCode } from '@/lib/shop-server';
import { isValidIban } from '@/lib/spayd';
import { getServerSupabase } from '@/lib/supabase-server';
import { actionSchema } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'shop', 'view');
    const db = getServerSupabase();
    const [products, variants, codes, designs, inventory, accounts, watch] = await Promise.all([
      db.from('shop_products').select('*').order('created_at', { ascending: false }),
      db.from('shop_variants').select('*').order('sort'),
      db.from('shop_codes').select('*').order('created_at', { ascending: false }).limit(500),
      db.from('shop_designs').select('*'),
      db.from('inv_items').select('id, name, quantity').eq('category', 'merch').neq('status', 'retired').order('name'),
      db.from('fin_accounts').select('id, name').eq('kind', 'cash'),
      db.from('shop_watch').select('variant_id').limit(5000),
    ]);
    for (const r of [products, variants, codes, designs]) if (r.error) throw r.error;
    const stock = new Map((inventory.data ?? []).map((i) => [i.id as string, Number(i.quantity)]));
    return NextResponse.json(
      {
        products: products.data,
        // U navázané varianty platí počet ze skladu (INV-050).
        variants: (variants.data ?? []).map((v) => (v.inv_item_id ? { ...v, stock: stock.get(v.inv_item_id as string) ?? 0 } : v)),
        orders: await loadOrders(),
        codes: codes.data,
        hourValue: Number(((await db.from('site_settings').select('value').eq('key', 'shop.loyalty').maybeSingle()).data?.value as { hour_value?: number } | undefined)?.hour_value) || 0,
        designs: designs.data,
        inventory: inventory.data ?? [],
        accounts: accounts.data ?? [],
        watchers: (watch.data ?? []).map((w) => w.variant_id),
        config: await loadShopConfig(),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/shop');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'shop', 'edit');
    const parsed = actionSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const db = getServerSupabase();
    const ok = <T extends { error: { message: string } | null }>(r: T): T => {
      if (r.error) throw r.error;
      return r;
    };
    const save = async (table: string, row: Record<string, unknown>, id?: string) => ok(id ? await db.from(table).update(row).eq('id', id) : await db.from(table).insert(row));
    const note = async (id: string, text: string) => {
      const { data } = ok(await db.from('shop_orders').select('log').eq('id', id).maybeSingle());
      ok(await db.from('shop_orders').update({ log: [...((data?.log as unknown[]) ?? []), { at: new Date().toISOString(), text }].slice(-100) }).eq('id', id));
    };
    let result: Record<string, unknown> = { ok: true };

    try {
      switch (body.action) {
        case 'product':
          await save('shop_products', body.row, body.id);
          break;
        case 'product_trash':
          // Skryje produkt z nabídky; objednávky a poukazy zůstávají platné.
          ok(await db.from('shop_products').update({ deleted_at: new Date().toISOString(), active: false }).eq('id', body.id));
          break;
        case 'product_restore':
          ok(await db.from('shop_products').update({ deleted_at: null }).eq('id', body.id));
          break;
        case 'variant':
          await save('shop_variants', body.row, body.id);
          break;
        case 'order': {
          const [order] = await loadOrders({ id: body.id });
          if (!order) return jsonError('not_found', 404);
          if (body.to === 'paid') {
            if (!(await markOrderPaid(order.id))) return jsonError('invalid_status', 409);
          } else if (body.to === 'cancelled') {
            if (!ok(await db.rpc('shop_cancel_order', { p_order: order.id })).data) return jsonError('invalid_status', 409);
            await mailOrder(order, 'cancelled');
          } else {
            // Hotovost při výdeji je zároveň platba (vzniknou i koupené poukazy).
            if (body.to === 'issued' && order.payment === 'cash' && !order.paid_at && (order.status === 'new' || order.status === 'ready')) {
              if (!(await markOrderPaid(order.id))) return jsonError('invalid_status', 409);
              order.status = 'paid';
              order.paid_at = new Date().toISOString();
            }
            const from = body.to === 'ready' ? (order.payment === 'cash' ? ['new', 'paid'] : ['paid']) : order.payment === 'cash' ? ['new', 'paid', 'ready'] : ['paid', 'ready'];
            if (!from.includes(order.status)) return jsonError('invalid_status', 409);
            const patch = body.to === 'issued' ? { status: 'issued', issued_at: new Date().toISOString(), paid_at: order.paid_at ?? new Date().toISOString() } : { status: 'ready' };
            ok(await db.from('shop_orders').update(patch).eq('id', order.id).eq('status', order.status));
            if (body.to === 'ready') await mailOrder(order, 'ready');
          }
          await note(order.id, `${ctx.profile.full_name ?? ''}: ${body.to}`);
          break;
        }
        case 'order_note':
          ok(await db.from('shop_orders').update({ internal_note: body.internal_note }).eq('id', body.id));
          break;
        case 'return':
          ok(await db.rpc('shop_return_item', { p_item: body.item_id, p_qty: body.qty, p_new_variant: body.new_variant }));
          await note(body.id, `${ctx.profile.full_name ?? ''}: ${body.new_variant ? 'výměna' : 'vratka'} ${body.qty} ks`);
          break;
        case 'pos': {
          // Pokladna na stánku (SHP-020): členská cena se uplatní jen na výslovný pokyn prodavače (člen se prokázal kartičkou).
          const id = ok(await db.rpc('shop_create_order', { p_order: { channel: 'pos', payment: body.payment, items: body.items, tip: body.tip, name: 'Stánek', email: '', is_member: body.member === true } })).data as string;
          if (body.payment === 'cash') {
            const now = new Date().toISOString();
            ok(await db.from('shop_orders').update({ status: 'issued', paid_at: now, issued_at: now }).eq('id', id));
          }
          const [order] = await loadOrders({ id });
          result = { ok: true, token: order.token, total: order.total };
          break;
        }
        case 'loyalty':
          ok(await db.from('site_settings').upsert({ key: 'shop.loyalty', value: { hour_value: body.hour_value }, is_public: false }, { onConflict: 'key' }));
          break;
        case 'code':
          ok(await db.from('shop_codes').upsert({ code: body.code, ...body.row }, { onConflict: 'code' }));
          break;
        case 'vouchers': {
          const codes = Array.from({ length: body.count }, () => newCode());
          ok(await db.from('shop_codes').insert(codes.map((code) => ({ code, kind: 'voucher', value: body.value, balance: body.value, valid_until: body.valid_until }))));
          result = { ok: true, codes };
          break;
        }
        case 'code_toggle':
          ok(await db.from('shop_codes').update({ active: body.active }).eq('code', body.code));
          break;
        case 'design':
          await save('shop_designs', body.row, body.id);
          break;
        case 'config':
          if (body.config.iban && !isValidIban(body.config.iban)) return jsonError('invalid_iban', 400);
          ok(await db.from('site_settings').upsert({ key: SHOP_CONFIG_KEY, value: body.config, is_public: false }, { onConflict: 'key' }));
          break;
      }
    } catch (error) {
      const e = error as { message?: string; code?: string };
      const known = shopErrorCode(e.message ?? '') ?? (e.code === '23505' ? 'already_exists' : null);
      if (known) return jsonError(known, 409);
      throw error;
    }
    await logAdminAction(ctx, { action: `shop.${body.action}`, targetType: 'shop', targetId: ('id' in body && body.id) || 'shop' });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/shop');
  }
}
