import { logSystemAction } from '@/lib/auth';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { DEFAULT_FIN_CONFIG, money, type BankRow, type FinConfig } from '@/lib/finance';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { sendMail } from '@/lib/mailer';
import { ADMIN_REGISTRATION_COLUMNS } from '@/lib/registrations';
import { loadTicketEvent, sendTicketMail } from '@/lib/registrations-server';
import { markOrderPaid } from '@/lib/shop-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const FIN_BUCKET = 'finance-docs';
export const FIN_CONFIG_KEY = 'finance.config';

export async function loadFinConfig(): Promise<FinConfig> {
  const { data, error } = await getServerSupabase().from('site_settings').select('value').eq('key', FIN_CONFIG_KEY).maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_FIN_CONFIG, ...((data?.value as Partial<FinConfig> | null) ?? {}) };
}

/** Označí registraci za zaplacenou a pošle vstupenku (FIN-001). false = už nečekala na platbu. */
export async function confirmRegistrationPayment(registrationId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const { data, error } = await getServerSupabase()
    .from('event_registrations')
    .update({ status: 'confirmed', payment_status: 'paid', paid_at: now, confirmed_at: now })
    .eq('id', registrationId)
    .eq('status', 'pending_payment')
    .eq('payment_status', 'unpaid')
    .select(`${ADMIN_REGISTRATION_COLUMNS}, ticket_token, event_id`)
    .maybeSingle();
  if (error) throw error;
  if (!data) return false;
  const row = data as unknown as Parameters<typeof sendTicketMail>[1] & { event_id: string };
  const event = await loadTicketEvent(row.event_id);
  if (event) await sendTicketMail('paid', row, event);
  return true;
}

/** Spáruje příchozí platbu podle variabilního symbolu (FIN-001/019). */
export async function matchTransaction(tx: { id: string; amount: number; vs: string }): Promise<boolean> {
  if (tx.amount <= 0 || !tx.vs) return false;
  const supabase = getServerSupabase();
  const mark = async (match_type: string, match_id: string, due: number) => {
    const { error } = await supabase.from('fin_transactions').update({ match_type, match_id, match_diff: Math.round((tx.amount - due) * 100) / 100 }).eq('id', tx.id);
    if (error) throw error;
    return true;
  };
  const reg = await supabase.from('event_registrations').select('id, amount_czk').eq('variable_symbol', tx.vs).eq('status', 'pending_payment').maybeSingle();
  if (reg.error) throw reg.error;
  if (reg.data) {
    if (tx.amount >= Number(reg.data.amount_czk)) await confirmRegistrationPayment(reg.data.id as string);
    return mark('registration', reg.data.id as string, Number(reg.data.amount_czk));
  }
  const invoice = await supabase.from('fin_invoices').select('id, amount').eq('direction', 'issued').eq('status', 'open').eq('vs', tx.vs).limit(1).maybeSingle();
  if (invoice.error) throw invoice.error;
  if (invoice.data) {
    if (tx.amount >= Number(invoice.data.amount)) {
      const { error } = await supabase.from('fin_invoices').update({ status: 'paid' }).eq('id', invoice.data.id);
      if (error) throw error;
    }
    return mark('invoice', invoice.data.id as string, Number(invoice.data.amount));
  }
  // E-shop (SHP-009): QR platba objednávky; prodej merche je vedlejší činnost.
  const order = await supabase.from('shop_orders').select('id, total').eq('vs', tx.vs).eq('status', 'new').maybeSingle();
  if (order.error) throw order.error;
  if (order.data) {
    if (tx.amount >= Number(order.data.total)) await markOrderPaid(order.data.id as string);
    const { error } = await supabase.from('fin_transactions').update({ activity: 'side', category: 'merch' }).eq('id', tx.id);
    if (error) throw error;
    return mark('order', order.data.id as string, Number(order.data.total));
  }
  // Členský příspěvek: platba s VS příspěvku ho uhradí jen jednou (podmínka status = 'unpaid' + unikátní paid_tx_id).
  const fee = await supabase.from('member_fees').select('id, user_id, amount').eq('vs', tx.vs).eq('status', 'unpaid').maybeSingle();
  if (fee.error) throw fee.error;
  if (fee.data) {
    if (tx.amount >= Number(fee.data.amount)) {
      const { data: paid, error } = await supabase.from('member_fees').update({ status: 'paid', paid_on: new Date().toISOString().slice(0, 10), paid_tx_id: tx.id }).eq('id', fee.data.id).eq('status', 'unpaid').select('id').maybeSingle();
      if (error && error.code !== '23505') throw error;
      if (paid) await logSystemAction({ action: 'finance.member_fee_paid', targetType: 'member_fee', targetId: fee.data.id as string, details: { user_id: fee.data.user_id, transaction_id: tx.id } });
    }
    return mark('member_fee', fee.data.id as string, Number(fee.data.amount));
  }
  const loan = await supabase.from('inv_loans').select('id, fee_czk, deposit_czk').eq('vs', tx.vs).limit(1).maybeSingle();
  if (loan.error) throw loan.error;
  if (loan.data) return mark('loan', loan.data.id as string, Number(loan.data.fee_czk) + Number(loan.data.deposit_czk));
  return false;
}

/** Uloží pohyby z výpisu, Fio nebo e-mailu; duplicity přeskočí a nové rovnou spáruje. */
export async function importRows(rows: BankRow[], accountId: string, source: 'import' | 'fio' | 'email', actor: string | null) {
  const supabase = getServerSupabase();
  const result = { added: 0, skipped: 0, matched: 0, locked: 0 };
  for (const row of rows.slice(0, 2000)) {
    const { data, error } = await supabase
      .from('fin_transactions')
      .insert({ account_id: accountId, booked_on: row.date, amount: row.amount, vs: row.vs, counterparty: row.counterparty, counterparty_account: row.account, description: row.message, source, external_id: `${accountId}:${row.externalId}`, created_by: actor })
      .select('id')
      .single();
    if (error) {
      if (error.code === '23505') result.skipped++;
      else if (error.message.includes('period_locked')) result.locked++;
      else throw error;
      continue;
    }
    result.added++;
    if (await matchTransaction({ id: data.id as string, amount: row.amount, vs: row.vs })) result.matched++;
  }
  return result;
}

/** Doklad do privátního bucketu: PDF beze změny, obrázek překódovaný (bez EXIF). */
export async function storeDocument(file: File, folder: string): Promise<string> {
  let data: Buffer = Buffer.from(await file.arrayBuffer());
  let ext = 'pdf';
  if (data.subarray(0, 5).toString('latin1') !== '%PDF-') {
    const source = sharp(data, { limitInputPixels: 50_000_000 });
    if (!['jpeg', 'png', 'webp'].includes((await source.metadata()).format ?? '')) throw new Error('invalid_file');
    data = await source.rotate().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    ext = 'webp';
  }
  const path = `${folder}/${randomUUID()}.${ext}`;
  const { error } = await getServerSupabase().storage.from(FIN_BUCKET).upload(path, data, { contentType: ext === 'pdf' ? 'application/pdf' : 'image/webp' });
  if (error) throw error;
  return path;
}

export async function mailFinance(to: string[], kind: 'underpaid' | 'reminder' | 'invoice' | 'payable' | 'recurring', values: Record<string, string | number>): Promise<boolean> {
  if (!to.length) return false;
  try {
    const t = (await getDictionary('cs')).financeMail;
    await sendMail({ to, subject: t[kind].subject, text: fmt(t[kind].text, values) });
    return true;
  } catch (error) {
    console.error('[finance] e-mail:', error instanceof Error ? error.message : error);
    return false;
  }
}

export { money };
