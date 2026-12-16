import { getModuleAccess } from '@/lib/public-content';
import { loadTicketEvent, sendTicketMail } from '@/lib/registrations-server';
import { getServerSupabase } from '@/lib/supabase-server';

/** Vstupenky do společného košíku (SHP-019): jen jednoduché placené akce; ostatní mají vlastní přihlášku. */
export type CartEvent = { id: string; slug: string; title_cs: string; title_en: string; starts_at: string; price_czk: number; price_member_czk: number | null };

type Row = CartEvent & { custom_fields: unknown; registration_rules: unknown; payment_due_days: number | null; registration_opens_at: string | null; registration_closes_at: string | null };
const empty = (v: unknown) => !v || (typeof v === 'object' && !Object.keys(v as object).length);

export const simpleEvent = (e: Pick<Row, 'custom_fields' | 'registration_rules' | 'payment_due_days' | 'registration_opens_at' | 'registration_closes_at'>, now: number) =>
  empty(e.custom_fields) && empty(e.registration_rules) && !e.payment_due_days &&
  (!e.registration_opens_at || Date.parse(e.registration_opens_at) <= now) && (!e.registration_closes_at || Date.parse(e.registration_closes_at) > now);

export async function cartEvents(): Promise<CartEvent[]> {
  if ((await getModuleAccess('events')) !== 'ok') return [];
  const { data, error } = await getServerSupabase()
    .from('events')
    .select('id, slug, title_cs, title_en, starts_at, price_czk, price_member_czk, custom_fields, registration_rules, payment_due_days, registration_opens_at, registration_closes_at')
    .eq('registration_enabled', true).eq('visibility', 'public').eq('status', 'published').is('deleted_at', null).gt('price_czk', 0).gt('starts_at', new Date().toISOString())
    .order('starts_at').limit(20);
  if (error) {
    console.error('[shop-tickets]', error.message);
    return [];
  }
  return ((data ?? []) as unknown as Row[]).filter((e) => simpleEvent(e, Date.now())).map((e) => ({
    id: e.id, slug: e.slug, title_cs: e.title_cs, title_en: e.title_en, starts_at: e.starts_at,
    price_czk: Number(e.price_czk), price_member_czk: e.price_member_czk === null ? null : Number(e.price_member_czk),
  }));
}

/** Zaregistruje kupujícího a připojí vstupenku k objednávce; vrací počet, který se nepodařil. */
export async function addTickets(order: { id: string; name: string; email: string }, eventIds: string[], buyer: { userId: string | null; isMember: boolean }, lang: 'cs' | 'en'): Promise<number> {
  if (!eventIds.length) return 0;
  const db = getServerSupabase();
  const available = new Set((await cartEvents()).map((e) => e.id));
  let failed = 0;
  for (const eventId of new Set(eventIds)) {
    try {
      if (!available.has(eventId)) throw new Error('nedostupná akce');
      const { data, error } = await db.rpc('register_for_event', { p_event_id: eventId, p_full_name: order.name, p_email: order.email, p_user_id: buyer.userId, p_is_member: buyer.isMember, p_lang: lang });
      const result = data as { id?: string; status?: string; error?: string } | null;
      if (error || !result?.id) throw new Error(error?.message ?? result?.error ?? 'registrace');
      // Náhradník nebo vstupenka zdarma do placeného košíku nepatří.
      const attached = result.status === 'pending_payment' && (await db.rpc('shop_attach_ticket', { p_order: order.id, p_registration: result.id })).data === true;
      if (!attached && result.status !== 'confirmed') {
        await db.from('event_registrations').update({ status: 'cancelled', cancelled_at: new Date().toISOString(), notify_promotion: false }).eq('id', result.id);
        throw new Error('nepřipojeno');
      }
    } catch (error) {
      failed++;
      console.error('[shop-tickets]', error instanceof Error ? error.message : error);
    }
  }
  return failed;
}

export type OrderTicket = { id: string; ticket_token: string; status: string; amount_czk: number; event: { title_cs: string; title_en: string } };

export async function orderTickets(orderId: string): Promise<OrderTicket[]> {
  const { data, error } = await getServerSupabase().from('event_registrations').select('id, ticket_token, status, amount_czk, event:events!inner(title_cs, title_en)').eq('shop_order_id', orderId);
  if (error) return [];
  return (data ?? []) as unknown as OrderTicket[];
}

/** Po zaplacení objednávky pošle vstupenky e-mailem (stav už přepnul databázový trigger). */
export async function mailPaidTickets(orderId: string): Promise<void> {
  const db = getServerSupabase();
  const { data } = await db.from('event_registrations').select('event_id, full_name, email, status, payment_status, amount_czk, variable_symbol, lang, custom_answers, ticket_token').eq('shop_order_id', orderId).eq('status', 'confirmed');
  for (const reg of data ?? []) {
    const event = await loadTicketEvent(reg.event_id);
    if (event) await sendTicketMail('paid', reg, event).catch((e) => console.error('[shop-tickets] e-mail:', e instanceof Error ? e.message : e));
  }
}

/** Tajný token objednávky, přes kterou se vstupenka platí; null = platí se samostatně. */
export async function shopOrderToken(registrationId: string): Promise<string | null> {
  const { data, error } = await getServerSupabase().from('event_registrations').select('order:shop_orders(token)').eq('id', registrationId).maybeSingle();
  if (error) return null;
  return (data?.order as unknown as { token: string } | null)?.token ?? null;
}
