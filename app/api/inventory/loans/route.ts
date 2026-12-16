import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { isQuarterHour, loanDays, loanPrice, type InvItem } from '@/lib/inventory';
import { assertInventory, loadInvConfig, loadLoans, loanErrorCode, mailLoan } from '@/lib/inventory-server';
import { ModuleHidden } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true }),
    items: z.array(z.object({ id: uuidSchema, qty: z.number().int().min(1).max(100) }).strict()).min(1).max(50),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

/** Žádost o výpůjčku (INV-002/005/027): košík více věcí na jeden protokol. Volné kusy hlídá databáze. */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    const { isMember } = await assertInventory(ctx);
    if (!rateLimit(`inventory-loan:${ctx.user.id}`, 10, 60 * 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { from, to, items, note } = parsed.data;
    const span = Date.parse(to) - Date.parse(from);
    if (span <= 0 || span > 31 * 86_400_000 || Date.parse(from) < Date.now() - 15 * 60_000 || !isQuarterHour(from) || !isQuarterHour(to)) return jsonError('invalid_input', 400);

    const supabase = getServerSupabase();
    const { data: rows, error } = await supabase.from('inv_items').select('id, price_member_czk, price_external_czk, deposit_czk').in('id', items.map((i) => i.id));
    if (error) throw error;
    const byId = new Map((rows ?? []).map((r) => [r.id as string, r as unknown as InvItem]));
    if (items.some((i) => !byId.has(i.id))) return jsonError('unavailable', 409);
    const price = loanPrice(items.map((i) => ({ qty: i.qty, item: byId.get(i.id)! })), loanDays(from, to), isMember);
    const config = await loadInvConfig();
    const { data: loanId, error: rpcError } = await supabase.rpc('inv_create_loan', {
      p_user: ctx.user.id,
      p_name: ctx.profile.full_name || ctx.profile.email || ctx.user.id,
      p_email: ctx.profile.email,
      p_from: from,
      p_to: to,
      p_items: items,
      p_status: 'requested',
      p_event: null,
      p_note: note ?? '',
      p_fee: price.fee,
      p_deposit: price.deposit,
      p_max_active: config.max_active_loans,
      p_self_service: true,
    });
    if (rpcError) {
      const code = loanErrorCode(rpcError.message);
      if (code) return jsonError(code, 409);
      throw rpcError;
    }
    const [loan] = await loadLoans({ id: loanId as string });
    if (loan) await mailLoan(loan, 'requested');
    return NextResponse.json({ ok: true, id: loanId }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'inventory/loans');
  }
}
