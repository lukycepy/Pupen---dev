import { stripeConfigured, stripeFee } from '@/lib/payments';
import { ADMIN_REGISTRATION_COLUMNS, type AdminRegistration } from '@/lib/registrations';
import { loadTicketEvent, sendTicketMail } from '@/lib/registrations-server';
import { markOrderPaid } from '@/lib/shop-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const PAYMENTS_KEY = 'payments.config';
export type PaymentsConfig = { enabled: boolean; account_id: string | null; packeta: boolean; shipping_czk: number };
const DEFAULTS: PaymentsConfig = { enabled: false, account_id: null, packeta: false, shipping_czk: 89 };
const db = () => getServerSupabase();

export async function paymentsConfig(): Promise<PaymentsConfig> {
  const { data } = await db().from('site_settings').select('value').eq('key', PAYMENTS_KEY).maybeSingle();
  return { ...DEFAULTS, ...((data?.value as Partial<PaymentsConfig> | null) ?? {}) };
}
/** Karta se nabízí jen s klíči i zapnutým přepínačem; chyba = vypnuto. */
export const cardEnabled = async () => stripeConfigured() && (await paymentsConfig().catch(() => DEFAULTS)).enabled;

async function payRegistration(id: string): Promise<boolean> {
  const now = new Date().toISOString();
  const { data, error } = await db()
    .from('event_registrations')
    .update({ status: 'confirmed', payment_status: 'paid', paid_at: now, confirmed_at: now })
    .eq('id', id).eq('status', 'pending_payment').eq('payment_status', 'unpaid')
    .select(`${ADMIN_REGISTRATION_COLUMNS}, ticket_token, event_id`);
  if (error) throw error;
  const row = data?.[0] as unknown as (AdminRegistration & { ticket_token: string; event_id: string }) | undefined;
  if (!row) return false;
  const event = await loadTicketEvent(row.event_id);
  if (event) await sendTicketMail('paid', row, event).catch((e) => console.error('[payments] e-mail:', e instanceof Error ? e.message : e));
  return true;
}

/** Zaúčtuje příjem a poplatek na účet brány (FIN-022); external_id brání dvojímu zápisu. */
async function book(accountId: string, session: string, kind: string, amount: number, fee: number | null) {
  const row = { account_id: accountId, booked_on: new Date().toISOString().slice(0, 10), activity: 'side' };
  const rows = [
    { ...row, amount, category: kind === 'order' ? 'merch' : 'tickets', description: 'Platba kartou', external_id: `stripe:${session}` },
    ...(fee ? [{ ...row, amount: -fee, category: 'fees', description: 'Poplatek platební brány', external_id: `stripe:${session}:fee` }] : []),
  ];
  const { error } = await db().from('fin_transactions').upsert(rows, { onConflict: 'external_id', ignoreDuplicates: true });
  if (error) console.error('[payments] zaúčtování:', error.message);
}

/** Potvrzená platba z webhooku. Peníze za už zaplacenou nebo zrušenou položku zůstanou jako „unmatched“ k vrácení. */
export async function settlePayment(sessionId: string, amountCzk: number, paymentIntent: string): Promise<void> {
  const { data: payment, error } = await db().from('payments').select('id, kind, ref_id, amount_czk, status').eq('session_id', sessionId).maybeSingle();
  if (error) throw error;
  if (!payment || payment.status !== 'created') return;
  let matched = false;
  if (payment.amount_czk === amountCzk) {
    if (payment.kind === 'order') {
      // Částka objednávky se mohla od založení platby změnit (doprava).
      const order = (await db().from('shop_orders').select('total').eq('id', payment.ref_id).maybeSingle()).data;
      matched = order?.total === amountCzk && (await markOrderPaid(payment.ref_id));
    } else matched = await payRegistration(payment.ref_id);
  }
  const fee = paymentIntent ? await stripeFee(paymentIntent).catch(() => null) : null;
  const config = await paymentsConfig();
  if (config.account_id) await book(config.account_id, sessionId, payment.kind, amountCzk, fee);
  const done = await db().from('payments').update({ status: matched ? 'paid' : 'unmatched', fee_czk: fee, paid_at: new Date().toISOString() }).eq('id', payment.id).eq('status', 'created');
  if (done.error) throw done.error;
}
