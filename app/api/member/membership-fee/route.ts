import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { getPaymentSettings } from '@/lib/payments/settings';
import { getOrCreatePendingFeeRequest } from '@/lib/membership/fees';
import { readOnlyGuardResponse } from '@/lib/security/read-only';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message || 'Error');
  const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
  return NextResponse.json({ error: message }, { status });
}

/** GET – stav členství, výše příspěvku, otevřená výzva a historie úhrad. */
export async function GET(req: Request) {
  try {
    const { user } = await requireMember(req);
    const supabase = getServerSupabase();
    const settings = await getPaymentSettings();
    const [prof, pending, payments] = await Promise.all([
      supabase.from('profiles').select('member_expires_at, member_since, member_no').eq('id', user.id).maybeSingle(),
      supabase.from('membership_fee_requests').select('*').eq('member_id', user.id).eq('status', 'pending').maybeSingle(),
      supabase.from('membership_payments').select('id, paid_at, amount, currency, period_start, period_end, vs, provider').eq('member_id', user.id).order('paid_at', { ascending: false }).limit(20),
    ]);
    return NextResponse.json({
      ok: true,
      feeAmount: settings.membershipFeeAmount,
      feeMonths: settings.membershipFeeMonths,
      paymentConfigured: !!settings.iban,
      profile: prof.data || null,
      pending: pending.error ? null : pending.data || null,
      payments: payments.error ? [] : payments.data || [],
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** POST – vytvoří (nebo vrátí existující) výzvu k úhradě s VS pro QR platbu. */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireMember(req);
    const settings = await getPaymentSettings({ fresh: true });
    if (!(settings.membershipFeeAmount > 0)) return NextResponse.json({ error: 'FEE_NOT_CONFIGURED' }, { status: 409 });
    if (!settings.iban) return NextResponse.json({ error: 'PAYMENT_NOT_CONFIGURED' }, { status: 409 });
    const request = await getOrCreatePendingFeeRequest(getServerSupabase(), {
      memberId: user.id,
      amount: settings.membershipFeeAmount,
      months: settings.membershipFeeMonths,
    });
    return NextResponse.json({ ok: true, request });
  } catch (error) {
    return errorResponse(error);
  }
}
