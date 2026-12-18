/* eslint-disable @next/next/no-img-element -- QR kódy jsou lokálně vygenerované data URI */
import { orderTickets } from '@/lib/shop-tickets';
import { cardEnabled, paymentsConfig } from '@/lib/payments-server';
import { packetaWidgetKey } from '@/lib/packeta';
import PacketaPicker from '@/app/components/payments/PacketaPicker';
import CardPayButton from '@/app/components/payments/CardPayButton';
import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import PrintButton from '../../PrintButton';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { ORDER_TOKEN_RE, loadOrders, loadShopConfig } from '@/lib/shop-server';
import { buildPaymentSpayd, isValidIban } from '@/lib/spayd';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' };

/** Stav objednávky, QR platba (SHP-009), QR k výdeji (SHP-013) a doklad o nákupu (SHP-014); tajný token v adrese. */
export default async function OrderPage({ params, searchParams }: { params: Promise<{ lang: string; token: string }>; searchParams: Promise<{ missed?: string }> }) {
  const { missed } = await searchParams;
  const { lang: raw, token } = await params;
  const lang = normalizeLocale(raw);
  if (!ORDER_TOKEN_RE.test(token)) notFound();
  const [order] = await loadOrders({ token }).catch(() => []);
  if (!order) notFound();
  const t = (await getDictionary(lang)).shopPage;
  const config = await loadShopConfig();
  const db = getServerSupabase();
  const options = { width: 320, margin: 2 };
  const payQr = order.status === 'new' && order.total > 0 && order.payment === 'qr' && isValidIban(config.iban)
    ? await QRCode.toDataURL(buildPaymentSpayd({ iban: config.iban, amount: order.total, variableSymbol: order.vs, message: `Pupen objednavka ${order.number}` }), options)
    : '';
  const pickupQr = order.status === 'cancelled' || order.status === 'issued' ? '' : await QRCode.toDataURL(`${getPublicBaseUrl()}/${lang}/admin?tab=shop&order=${order.number}`, options);
  const paid = ['paid', 'ready', 'issued'].includes(order.status);
  const open = order.status === 'new' && order.total > 0 && order.channel === 'web';
  const [card, payments, delivery] = await Promise.all([
    open ? cardEnabled() : false,
    paymentsConfig().catch(() => null),
    db.from('shop_orders').select('shipping_czk, packeta_point_name, packet_id').eq('id', order.id).maybeSingle().then((r) => r.data),
  ]);
  const dict = (await getDictionary(lang)).paymentsPage;
  const tickets = await orderTickets(order.id);
  const ids = order.items.map((i) => i.product_id).filter(Boolean) as string[];
  const digital = paid && ids.length ? ((await db.from('shop_products').select('id, name_cs').in('id', ids).not('digital_path', 'is', null)).data ?? []) : [];
  const vouchers = paid ? ((await db.from('shop_codes').select('code, balance').eq('order_id', order.id).eq('active', true)).data ?? []) : [];

  return (
    <div className="mx-auto max-w-2xl space-y-5 bg-white px-4 py-10 text-black dark:bg-black dark:text-white">
      <h1 className="text-2xl font-extrabold">{fmt(t.orderTitle, { number: order.number })}</h1>
      <p className="font-bold">
        {t.statuses[order.status]} · {new Date(order.created_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'Europe/Prague' })}
      </p>
      {missed ? <p role="alert" className="rounded-xl border-2 border-red-700 p-3 text-sm font-bold text-red-700 dark:border-red-400 dark:text-red-400">{t.ticketsMissed}</p> : null}
      {tickets.map((ticket) => (
        <Link key={ticket.id} href={`/${lang}/vstupenka/${ticket.ticket_token}`} className="block font-bold underline">
          {t.ticket}: {lang === 'en' ? ticket.event.title_en || ticket.event.title_cs : ticket.event.title_cs} · {Number(ticket.amount_czk)} Kč{ticket.status === 'cancelled' ? ` · ${t.statuses.cancelled}` : ''}
        </Link>
      ))}
      <table className="w-full border-2 border-black text-sm dark:border-white">
        <tbody>
          {order.items.map((i) => (
            <tr key={i.id} className="border-b border-black dark:border-white">
              <td className="p-2">
                <span className="font-bold">{i.qty}× {i.name}</span>
                {i.components.map((c, n) => <span key={n} className="block text-xs">{c.label}</span>)}
                {i.preorder_wave ? <span className="block text-xs">{fmt(t.preorder, { wave: i.preorder_wave })}</span> : null}
              </td>
              <td className="p-2 text-right">{i.unit_price * i.qty} Kč</td>
            </tr>
          ))}
          {[[t.discount, -order.discount], [t.voucher, -order.voucher_used], [t.tipLine, order.tip], [dict.shipping, delivery?.shipping_czk ?? 0]].map(([label, value]) =>
            value ? (
              <tr key={label as string}><td className="p-2">{label}</td><td className="p-2 text-right">{value} Kč</td></tr>
            ) : null,
          )}
          <tr className="border-t-2 border-black font-extrabold dark:border-white"><td className="p-2">{t.total}</td><td className="p-2 text-right">{order.total} Kč</td></tr>
        </tbody>
      </table>
      <p className="text-sm">{t.seller} {t.paymentNote} {t.payments[order.payment]} · VS {order.vs}</p>
      {delivery?.packeta_point_name ? <p className="text-sm font-bold">{dict.point}: {delivery.packeta_point_name}{delivery.packet_id ? ` · ${dict.packet} ${delivery.packet_id}` : ''}</p> : null}
      {open && payments?.packeta && packetaWidgetKey() ? <PacketaPicker apiKey={packetaWidgetKey()} token={token} lang={lang} label={delivery?.packeta_point_name ? dict.changePoint : fmt(dict.choosePoint, { price: payments.shipping_czk })} error={dict.error} /> : null}
      {card ? <CardPayButton kind="order" token={token} lang={lang} label={dict.payCard} error={dict.error} /> : null}
      {payQr ? (
        <div className="print:hidden">
          <p className="font-bold">{fmt(t.payNow, { days: config.expire_days })}</p>
          <img src={payQr} alt={t.payQr} width={240} height={240} className="rounded-xl border-2 border-black bg-white p-2" />
        </div>
      ) : null}
      {pickupQr ? (
        <div className="print:hidden">
          <p className="font-bold">{fmt(t.pickup, { place: config.pickup_location })} {order.pickup_slot}</p>
          <img src={pickupQr} alt={t.pickupQr} width={200} height={200} className="rounded-xl border-2 border-black bg-white p-2" />
        </div>
      ) : null}
      {digital.map((d) => (
        <a key={d.id as string} href={`/api/shop/orders/${token}/download?product=${d.id}`} className="block font-bold underline print:hidden">{fmt(t.download, { name: d.name_cs as string })}</a>
      ))}
      {vouchers.map((v) => (
        <Link key={v.code as string} href={`/${lang}/eshop/poukaz/${v.code}?t=${token}`} className="block font-bold underline print:hidden">{fmt(t.showVoucher, { code: v.code as string })}</Link>
      ))}
      <PrintButton label={t.print} />
    </div>
  );
}
