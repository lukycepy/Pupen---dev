import { getServerSupabase } from '@/lib/supabase-server';
import { getMailerWithSettingsOrQueueTransporter, getSenderFromSettings } from '@/lib/email/mailer';
import { sendMailWithQueueFallback } from '@/lib/email/queue';
import { escapeHtml } from '@/lib/richtext-shared';
import { buildPaymentQrPath } from '@/lib/payments/spd';
import { getPaymentSettings } from '@/lib/payments/settings';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { writeAuditLog } from '@/lib/audit/audit-log';
import { merchPaymentMessage, type MerchOrderItemRow, type MerchOrderRow } from '@/lib/merch';

type Supabase = ReturnType<typeof getServerSupabase>;

const money = (n: number, lang: string) =>
  `${Number(n || 0).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ', { maximumFractionDigits: 2 })} Kč`;

async function loadOrder(supabase: Supabase, orderId: string) {
  const [o, items] = await Promise.all([
    supabase.from('merch_orders').select('*').eq('id', orderId).maybeSingle(),
    supabase.from('merch_order_items').select('*').eq('order_id', orderId),
  ]);
  if (o.error) throw o.error;
  if (items.error) throw items.error;
  return { order: o.data as MerchOrderRow | null, items: (items.data || []) as MerchOrderItemRow[] };
}

function itemsTable(items: MerchOrderItemRow[], lang: string) {
  const rows = items
    .map(
      (i) =>
        `<tr><td style="padding:4px 8px">${escapeHtml(i.item_name)}${i.variant_label ? ` <span style="color:#666">(${escapeHtml(i.variant_label)})</span>` : ''}</td>` +
        `<td style="padding:4px 8px;text-align:right">${i.qty}×</td><td style="padding:4px 8px;text-align:right">${money(i.unit_price * i.qty, lang)}</td></tr>`,
    )
    .join('');
  return `<table style="border-collapse:collapse;width:100%;font-size:14px">${rows}</table>`;
}

/** Potvrzení objednávky s QR platbou (obrázek z /api/payments/qr – funguje i přes frontu e-mailů). */
export async function sendMerchOrderConfirmation(orderId: string) {
  const supabase = getServerSupabase();
  const { order, items } = await loadOrder(supabase, orderId);
  if (!order) return;
  const en = order.lang === 'en';
  const lang = order.lang;
  const settings = await getPaymentSettings().catch(() => null);
  const base = getPublicBaseUrl();
  const qrUrl = `${base}${buildPaymentQrPath({ amount: order.total_czk, vs: order.variable_symbol, message: merchPaymentMessage(order.variable_symbol), format: 'png', size: 260 })}`;
  const account = settings?.bankAccount || settings?.iban || '';

  const subject = en ? `Merch order ${order.variable_symbol} – payment details` : `Objednávka merche ${order.variable_symbol} – platební údaje`;
  const html = `
<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#111">
  <h2 style="margin:0 0 12px">${en ? 'Thank you for your order!' : 'Děkujeme za objednávku!'}</h2>
  <p>${en ? 'Hi' : 'Dobrý den'} ${escapeHtml(order.customer_name)},</p>
  <p>${en ? 'we have reserved these items for you:' : 'rezervovali jsme pro vás tyto položky:'}</p>
  ${itemsTable(items, lang)}
  <p style="font-size:16px"><strong>${en ? 'Total' : 'Celkem'}: ${money(order.total_czk, lang)}</strong></p>
  <h3 style="margin:20px 0 8px">${en ? 'Payment' : 'Platba'}</h3>
  <p style="margin:0">${account ? `${en ? 'Account' : 'Účet'}: <strong>${escapeHtml(account)}</strong><br/>` : ''}
  ${en ? 'Variable symbol' : 'Variabilní symbol'}: <strong>${escapeHtml(order.variable_symbol)}</strong><br/>
  ${en ? 'Amount' : 'Částka'}: <strong>${money(order.total_czk, lang)}</strong></p>
  <p><img src="${qrUrl}" width="220" height="220" alt="QR" style="display:block;border:1px solid #eee;border-radius:8px"/></p>
  <h3 style="margin:20px 0 8px">${en ? 'Pickup code' : 'Kód pro vyzvednutí'}</h3>
  <p style="font-size:24px;letter-spacing:4px;font-weight:bold;margin:0">${escapeHtml(order.pickup_code)}</p>
  <p style="color:#555;font-size:13px">${
    en
      ? 'Once your payment is matched, we will let you know when the order is ready. Show the pickup code when collecting it.'
      : 'Po spárování platby vám dáme vědět, až bude objednávka připravená. Při vyzvednutí ukažte kód.'
  }</p>
</div>`;

  const transporter = await getMailerWithSettingsOrQueueTransporter();
  const from = await getSenderFromSettings('finance');
  await sendMailWithQueueFallback({
    transporter,
    message: { from, to: order.customer_email, subject, html },
    meta: { kind: 'merch_order_created' },
    supabase,
  });
}

/** Krátké oznámení o změně stavu (zaplaceno / připraveno k vyzvednutí). */
export async function sendMerchStatusEmail(orderId: string) {
  const supabase = getServerSupabase();
  const { order, items } = await loadOrder(supabase, orderId);
  if (!order || !['paid', 'ready_for_pickup'].includes(order.status)) return;
  const en = order.lang === 'en';
  const ready = order.status === 'ready_for_pickup';
  const subject = ready
    ? en ? `Order ${order.variable_symbol} is ready for pickup` : `Objednávka ${order.variable_symbol} je připravená k vyzvednutí`
    : en ? `Payment for order ${order.variable_symbol} received` : `Platba za objednávku ${order.variable_symbol} přijata`;
  const html = `
<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#111">
  <p>${en ? 'Hi' : 'Dobrý den'} ${escapeHtml(order.customer_name)},</p>
  <p>${ready ? (en ? 'your order is ready for pickup.' : 'vaše objednávka je připravená k vyzvednutí.') : en ? 'we have received your payment.' : 'přijali jsme vaši platbu.'}</p>
  ${itemsTable(items, order.lang)}
  <p>${en ? 'Pickup code' : 'Kód pro vyzvednutí'}: <strong style="font-size:20px;letter-spacing:3px">${escapeHtml(order.pickup_code)}</strong></p>
</div>`;
  const transporter = await getMailerWithSettingsOrQueueTransporter();
  const from = await getSenderFromSettings('finance');
  await sendMailWithQueueFallback({
    transporter,
    message: { from, to: order.customer_email, subject, html },
    meta: { kind: `merch_order_${order.status}` },
    supabase,
  });
}

type BankTx = { id?: string | null; vs?: string | null; amount?: number | string | null };

/**
 * Párování příchozích plateb s objednávkami merche (VS + plná částka).
 * Volá se z `runBankMatching` pro transakce, které nespárovaly faktury, vstupenky ani příspěvky.
 */
export async function matchMerchOrders(
  supabase: Supabase,
  txs: BankTx[],
  opts: { dryRun: boolean; req?: Request | null },
): Promise<{ matched: number; pairedIds: string[]; errors: Array<{ bankTransactionId: string; vs: string; error: string }> }> {
  const out = { matched: 0, pairedIds: [] as string[], errors: [] as Array<{ bankTransactionId: string; vs: string; error: string }> };
  const candidates = txs.filter((tx) => String(tx.id || '') && /^1\d{9}$/.test(String(tx.vs || '').trim()));
  if (!candidates.length) return out;

  const used = await supabase.from('merch_orders').select('bank_transaction_id').in('bank_transaction_id', candidates.map((t) => String(t.id)));
  if (used.error) {
    if (/merch_orders/i.test(used.error.message)) return out;
    throw used.error;
  }
  const usedIds = new Set((used.data || []).map((r: { bank_transaction_id: string | null }) => String(r.bank_transaction_id || '')));

  for (const tx of candidates) {
    const bankTransactionId = String(tx.id);
    if (usedIds.has(bankTransactionId)) continue;
    const vs = String(tx.vs).trim();
    try {
      const res = await supabase.from('merch_orders').select('id, status, total_czk').eq('variable_symbol', vs).eq('status', 'pending_payment').maybeSingle();
      if (res.error) throw res.error;
      if (!res.data) continue;
      const amount = Number(tx.amount || 0);
      if (amount + 0.009 < Number(res.data.total_czk || 0)) continue;
      out.matched += 1;
      out.pairedIds.push(bankTransactionId);
      if (opts.dryRun) continue;
      const upd = await supabase.rpc('merch_set_order_status', {
        p_order_id: res.data.id,
        p_status: 'paid',
        p_actor: 'bank-matching',
        p_bank_transaction_id: bankTransactionId,
        p_paid_amount: amount,
      });
      if (upd.error) throw upd.error;
      await writeAuditLog({
        req: opts.req ?? null,
        actorUserId: null,
        actorEmail: 'cron',
        action: 'merch_order.match',
        entity: { type: 'merch_order', id: String(res.data.id) },
        before: res.data,
        after: { ...res.data, status: 'paid' },
        details: { bank_transaction_id: bankTransactionId, vs, amount },
      });
      await sendMerchStatusEmail(String(res.data.id)).catch(() => {});
    } catch (error) {
      out.errors.push({ bankTransactionId, vs, error: error instanceof Error ? error.message : String((error as { message?: unknown })?.message || error) });
    }
  }
  return out;
}
