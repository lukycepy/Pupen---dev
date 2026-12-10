import { randomInt } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export type MembershipFeeRequestRow = {
  id: string;
  created_at: string;
  member_id: string;
  vs: string;
  amount: number;
  currency: string;
  months: number;
  status: 'pending' | 'paid' | 'cancelled';
  paid_at: string | null;
  bank_transaction_id: string | null;
  membership_payment_id: string | null;
};

/** VS členského příspěvku: 10 číslic začínajících 9 (VS objednávek akcí začínají rokem 26–89). */
export function generateMembershipFeeVs() {
  return `9${String(randomInt(0, 1_000_000_000)).padStart(9, '0')}`;
}

export function addMonths(date: Date, months: number) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

/** Vrátí otevřenou výzvu člena, případně vytvoří novou (VS je unikátní, max. 1 otevřená na člena). */
export async function getOrCreatePendingFeeRequest(
  supabase: SupabaseClient,
  input: { memberId: string; amount: number; months: number },
): Promise<MembershipFeeRequestRow> {
  const existing = await supabase
    .from('membership_fee_requests')
    .select('*')
    .eq('member_id', input.memberId)
    .eq('status', 'pending')
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) {
    const row = existing.data as MembershipFeeRequestRow;
    // Změnil-li admin mezitím výši příspěvku, otevřenou výzvu aktualizujeme (VS zůstává).
    if (Number(row.amount) !== input.amount || row.months !== input.months) {
      const upd = await supabase
        .from('membership_fee_requests')
        .update({ amount: input.amount, months: input.months, updated_at: new Date().toISOString() })
        .eq('id', row.id)
        .select('*')
        .single();
      if (upd.error) throw upd.error;
      return upd.data as MembershipFeeRequestRow;
    }
    return row;
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const ins = await supabase
      .from('membership_fee_requests')
      .insert([{ member_id: input.memberId, vs: generateMembershipFeeVs(), amount: input.amount, months: input.months, currency: 'CZK' }])
      .select('*')
      .single();
    if (!ins.error) return ins.data as MembershipFeeRequestRow;
    if (String((ins.error as { code?: string }).code) !== '23505') throw ins.error;
    // kolize VS nebo souběžně vytvořená výzva → zkusit znovu / načíst existující
    const again = await supabase.from('membership_fee_requests').select('*').eq('member_id', input.memberId).eq('status', 'pending').maybeSingle();
    if (again.data) return again.data as MembershipFeeRequestRow;
  }
  throw new Error('VS_GENERATION_FAILED');
}

/**
 * Zaúčtuje úhradu výzvy: membership_payments + prodloužení profiles.member_expires_at.
 * Idempotentní – výzva se přepíná z pending na paid podmíněným UPDATE.
 */
export async function settleMembershipFeeRequest(
  supabase: SupabaseClient,
  input: { request: MembershipFeeRequestRow; bankTransactionId: string | null; amount: number; paidAt: string; provider: string },
) {
  const claim = await supabase
    .from('membership_fee_requests')
    .update({ status: 'paid', paid_at: input.paidAt, bank_transaction_id: input.bankTransactionId, updated_at: new Date().toISOString() })
    .eq('id', input.request.id)
    .eq('status', 'pending')
    .select('id');
  if (claim.error) throw claim.error;
  if (!claim.data?.length) return { settled: false as const };

  const prof = await supabase.from('profiles').select('member_expires_at').eq('id', input.request.member_id).maybeSingle();
  if (prof.error) throw prof.error;
  const now = new Date();
  const cur = (prof.data as { member_expires_at?: string | null } | null)?.member_expires_at;
  const curDate = cur ? new Date(cur) : null;
  const base = curDate && curDate > now ? curDate : now;
  const periodEnd = addMonths(base, input.request.months);

  const pay = await supabase
    .from('membership_payments')
    .insert([
      {
        member_id: input.request.member_id,
        provider: input.provider,
        provider_tx_id: input.bankTransactionId,
        paid_at: input.paidAt,
        amount: input.amount,
        currency: 'CZK',
        period_start: base.toISOString(),
        period_end: periodEnd.toISOString(),
        vs: input.request.vs,
        raw: { fee_request_id: input.request.id },
        updated_at: now.toISOString(),
      },
    ])
    .select('id')
    .single();
  if (pay.error) throw pay.error;

  await supabase.from('membership_fee_requests').update({ membership_payment_id: pay.data.id }).eq('id', input.request.id);
  await supabase
    .from('profiles')
    .update({ member_expires_at: periodEnd.toISOString(), member_expiry_notice_stage: null, member_expiry_notice_at: null })
    .eq('id', input.request.member_id);

  return { settled: true as const, paymentId: String(pay.data.id), memberExpiresAt: periodEnd.toISOString() };
}
