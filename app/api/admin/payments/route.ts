import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { createPacket, packetLabel, packetaWidgetKey } from '@/lib/packeta';
import { stripeConfigured } from '@/lib/payments';
import { PAYMENTS_KEY, paymentsConfig } from '@/lib/payments-server';
import { hasModulePermission } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ok = (body: unknown) => NextResponse.json(body, { headers: NO_STORE_HEADERS });

export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'shop', 'view');
    const db = getServerSupabase();
    const label = new URL(req.url).searchParams.get('label');
    if (label) {
      if (!uuidSchema.safeParse(label).success) return jsonError('invalid', 400);
      const { data } = await db.from('shop_orders').select('packet_id').eq('id', label).maybeSingle();
      if (!data?.packet_id) return jsonError('not_found', 404);
      const pdf = await packetLabel(data.packet_id);
      return new NextResponse(new Uint8Array(pdf), { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="stitek-${data.packet_id}.pdf"` } });
    }
    const finance = hasModulePermission(ctx.profile, 'finance' as never, 'view');
    const [config, payments, shipments, accounts] = await Promise.all([
      paymentsConfig(),
      db.from('payments').select('id, kind, amount_czk, fee_czk, status, paid_at').neq('status', 'created').order('paid_at', { ascending: false }).limit(50),
      db.from('shop_orders').select('id, number, status, packeta_point_name, packet_id').not('packeta_point_id', 'is', null).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(50),
      finance ? db.from('fin_accounts').select('id, name').eq('active', true) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    ]);
    return ok({ config, stripe: stripeConfigured(), packeta: !!packetaWidgetKey(), labels: !!process.env.PACKETA_API_PASSWORD, payments: payments.data ?? [], shipments: shipments.data ?? [], accounts: accounts.data ?? [] });
  } catch (error) {
    return authErrorResponse(error, 'admin/payments');
  }
}

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('config'), enabled: z.boolean(), account_id: uuidSchema.nullable(), packeta: z.boolean(), shipping_czk: z.number().int().min(0).max(1000) }),
  z.object({ action: z.literal('ship'), id: uuidSchema }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'shop', 'edit');
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    const db = getServerSupabase();
    if (b.action === 'config') {
      const current = await paymentsConfig();
      // Účet pro zaúčtování smí měnit jen správce financí.
      if (b.account_id !== current.account_id && !hasModulePermission(ctx.profile, 'finance' as never, 'edit')) return jsonError('forbidden', 403);
      const value = { enabled: b.enabled, account_id: b.account_id, packeta: b.packeta, shipping_czk: b.shipping_czk };
      const { error } = await db.from('site_settings').upsert({ key: PAYMENTS_KEY, value, is_public: false }, { onConflict: 'key' });
      if (error) throw error;
    } else {
      const { data: o } = await db.from('shop_orders').select('number, name, email, total, status, packeta_point_id, packet_id').eq('id', b.id).maybeSingle();
      if (!o?.packeta_point_id || o.packet_id || !['paid', 'ready'].includes(o.status)) return jsonError('conflict', 409);
      const packet = await createPacket({ number: o.number, name: o.name, email: o.email, pointId: o.packeta_point_id, value: o.total });
      const { error } = await db.from('shop_orders').update({ packet_id: packet }).eq('id', b.id);
      if (error) throw error;
    }
    await logAdminAction(ctx, { action: `payments.${b.action}`, targetType: 'shop' });
    return ok({ ok: true });
  } catch (error) {
    return authErrorResponse(error, 'admin/payments');
  }
}
