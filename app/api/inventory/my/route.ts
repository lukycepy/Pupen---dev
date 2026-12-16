import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { assertInventory, loadInvConfig, loadLoans } from '@/lib/inventory-server';
import { ModuleHidden } from '@/lib/members-server';
import { buildPaymentSpayd, isValidIban } from '@/lib/spayd';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Moje výpůjčky s QR platbou (INV-035) a pro členy klíče (INV-019). */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const { isMember } = await assertInventory(ctx);
    const [loans, config] = await Promise.all([loadLoans({ userId: ctx.user.id }), loadInvConfig()]);
    const items = await Promise.all(
      loans.map(async (loan) => {
        const amount = loan.fee_czk + (loan.deposit_state === 'none' ? loan.deposit_czk : 0);
        const payable = amount > 0 && ['approved', 'issued'].includes(loan.status) && isValidIban(config.iban);
        const paymentQr = payable ? await QRCode.toDataURL(buildPaymentSpayd({ iban: config.iban, amount, variableSymbol: loan.vs, message: 'Pupen pujcovna' }), { width: 320, margin: 2 }) : null;
        return { ...loan, paymentQr };
      }),
    );
    let keys: { id: string; name: string; holder: string | null; mine: boolean }[] = [];
    if (isMember) {
      const { data, error } = await getServerSupabase().from('inv_items').select('id, name, holder_id').eq('category', 'key').eq('status', 'available').order('name');
      if (error) throw error;
      const holders = (data ?? []).map((k) => k.holder_id as string | null).filter(Boolean) as string[];
      const { data: people } = holders.length ? await getServerSupabase().from('profiles').select('id, full_name').in('id', holders) : { data: [] };
      const names = new Map((people ?? []).map((p) => [p.id as string, p.full_name as string]));
      keys = (data ?? []).map((k) => ({ id: k.id as string, name: k.name as string, holder: k.holder_id ? (names.get(k.holder_id as string) ?? '—') : null, mine: k.holder_id === ctx.user.id }));
    }
    return NextResponse.json({ isMember, loans: items, keys }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'inventory/my');
  }
}
