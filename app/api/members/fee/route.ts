import QRCode from 'qrcode';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireUser } from '@/lib/auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildPaymentSpayd, isValidIban } from '@/lib/spayd';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Stav vlastního členského příspěvku (poslední vypsané období) a QR platba (SPAYD s VS příspěvku) u nezaplaceného.
 * Čte service role až po přihlášení a jen řádky přihlášeného uživatele.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const db = getServerSupabase();
    const { data: fee, error } = await db.from('member_fees').select('period, amount, status, due_on, paid_on, vs').eq('user_id', ctx.user.id).order('period', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    if (!fee) return NextResponse.json({ fee: null }, { headers: NO_STORE_HEADERS });
    let qr: string | null = null;
    if (fee.status === 'unpaid' && Number(fee.amount) > 0) {
      const { data: account } = await db.from('fin_accounts').select('iban').eq('active', true).eq('kind', 'bank').neq('iban', '').order('name').limit(1).maybeSingle();
      if (account?.iban && isValidIban(account.iban as string)) {
        qr = await QRCode.toDataURL(buildPaymentSpayd({ iban: account.iban as string, amount: Number(fee.amount), variableSymbol: fee.vs as string, message: `Clensky prispevek ${fee.period}` }), { margin: 1, width: 240 });
      }
    }
    return NextResponse.json({ fee: { period: fee.period, amount: Number(fee.amount), status: fee.status, due_on: fee.due_on, paid_on: fee.paid_on, vs: fee.status === 'unpaid' ? fee.vs : null }, qr }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/fee');
  }
}
