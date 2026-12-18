import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { todayPrague } from '@/lib/calendar';
import { acquireCronLock, cronAuthorized, inBatches, recordCronRun } from '@/lib/cron';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { loadOrders, loadShopConfig, mailOrder } from '@/lib/shop-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Každou hodinu: storno nezaplacených QR objednávek (SHP-021), hlídací pes (SHP-016), denní upozornění na
 * nízký sklad (SHP-041) a měsíční zaúčtování hotovostních prodejů do Financí (SHP-043).
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const db = getServerSupabase();
  const result = { cancelled: 0, watch: 0, lowStock: 0, booked: 0 };
  try {
    const config = await loadShopConfig();
    const t = (await getDictionary('cs')).shopPage.mail;
    const limit = Date.now() - config.expire_days * 86_400_000;
    const orders = await loadOrders();
    for (const o of orders.filter((o) => o.status === 'new' && o.payment === 'qr' && Date.parse(o.created_at) < limit)) {
      const res = await db.rpc('shop_cancel_order', { p_order: o.id, p_only_unpaid: true });
      if (res.error) throw res.error;
      if (!res.data) continue;
      result.cancelled++;
      await mailOrder(o, 'cancelled');
    }

    const watch = await db.from('shop_watch').select('variant_id, email, shop_variants(label, shop_products(name_cs, slug))').limit(500);
    if (watch.error) throw watch.error;
    await inBatches(watch.data, 10, 1000, async (w) => {
      const stock = await db.rpc('shop_stock', { p_variant: w.variant_id });
      if (stock.error || !(Number(stock.data) > 0)) return;
      const v = w.shop_variants as unknown as { label: string; shop_products: { name_cs: string; slug: string } };
      await sendMail({ to: [w.email as string], subject: t.watchSubject, text: fmt(t.watchText, { name: `${v.shop_products.name_cs} (${v.label})`, url: `${getPublicBaseUrl()}/cs/eshop` }) });
      const { error } = await db.from('shop_watch').delete().match({ variant_id: w.variant_id, email: w.email });
      if (error) throw error;
      result.watch++;
    });

    // Nízký sklad nejvýš jednou denně.
    const today = todayPrague();
    const last = await db.from('site_settings').select('value').eq('key', 'shop.low_stock_sent').maybeSingle();
    if (config.admin_emails.length && last.data?.value !== today) {
      const variants = await db.from('shop_variants').select('id, label, min_stock, shop_products(name_cs)').eq('active', true).gt('min_stock', 0);
      if (variants.error) throw variants.error;
      const low: string[] = [];
      for (const v of variants.data) {
        const stock = Number((await db.rpc('shop_stock', { p_variant: v.id })).data ?? 0);
        if (stock < Number(v.min_stock)) low.push(`${(v.shop_products as unknown as { name_cs: string }).name_cs} ${v.label}: ${stock}`);
      }
      if (low.length) {
        await sendMail({ to: config.admin_emails, subject: t.lowSubject, text: low.join('\n') });
        const { error } = await db.from('site_settings').upsert({ key: 'shop.low_stock_sent', value: today, is_public: false }, { onConflict: 'key' });
        if (error) throw error;
        result.lowStock = low.length;
      }
    }

    // Hotovost za minulé měsíce do pokladny ve Financích; QR platby přicházejí z bankovního výpisu, ty se sem nepočítají.
    if (config.cash_account_id) {
      const month = today.slice(0, 7);
      const cash = await db.from('shop_orders').select('id, total, paid_at').eq('payment', 'cash').in('status', ['paid', 'issued']).is('booked_at', null).not('paid_at', 'is', null).lt('paid_at', `${month}-01`).gt('total', 0).limit(5000);
      if (cash.error) throw cash.error;
      const byMonth = new Map<string, { sum: number; ids: string[] }>();
      for (const o of cash.data) {
        const m = (o.paid_at as string).slice(0, 7);
        const row = byMonth.get(m) ?? { sum: 0, ids: [] };
        row.sum += Number(o.total);
        row.ids.push(o.id as string);
        byMonth.set(m, row);
      }
      for (const [m, row] of byMonth) {
        const [y, mm] = m.split('-').map(Number);
        const end = new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10);
        const { error } = await db.from('fin_transactions').insert({ account_id: config.cash_account_id, booked_on: end, amount: row.sum, activity: 'side', category: 'merch', description: `E-shop hotově ${m}`, external_id: `shop:${m}:${row.ids.sort()[0]}` });
        // Uzavřené nebo už zaúčtované období: objednávky zůstanou nezaúčtované.
        if (error) {
          console.error('[cron/shop] zaúčtování:', error.message);
          continue;
        }
        const mark = await db.from('shop_orders').update({ booked_at: new Date().toISOString() }).in('id', row.ids);
        if (mark.error) throw mark.error;
        result.booked += row.ids.length;
      }
    }
    await recordCronRun('shop', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/shop]', error instanceof Error ? error.message : error);
    await recordCronRun('shop', false, result);
    return jsonError('server_error', 500);
  }
}
