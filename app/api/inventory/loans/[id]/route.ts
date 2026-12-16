import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { isQuarterHour } from '@/lib/inventory';
import { assertInventory, loadLoans, loanErrorCode } from '@/lib/inventory-server';
import { ModuleHidden } from '@/lib/members-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Detail pro předávací protokol (INV-043): vlastník výpůjčky nebo správce skladu. */
export async function GET(req: Request, { params }: Params) {
  try {
    const ctx = await requireUser(req);
    const { id } = await params;
    const manager = effectiveAccess(ctx.profile, 'inventory') !== null;
    if (!manager) await assertInventory(ctx);
    const [loan] = uuidSchema.safeParse(id).success ? await loadLoans({ id }) : [];
    if (!loan || (!manager && loan.user_id !== ctx.user.id)) return jsonError('not_found', 404);
    return NextResponse.json({ loan, own: loan.user_id === ctx.user.id }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'inventory/loans/[id]');
  }
}

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('cancel') }).strict(),
  z.object({ action: z.literal('confirm') }).strict(),
  z.object({ action: z.literal('extend'), to: z.string().datetime({ offset: true }) }).strict(),
]);

/** Vlastní výpůjčka: zrušení, potvrzení protokolu (INV-043), prodloužení (INV-041). */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireUser(req);
    await assertInventory(ctx);
    const { id } = await params;
    const [loan] = uuidSchema.safeParse(id).success ? await loadLoans({ id, userId: ctx.user.id }) : [];
    if (!loan) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const supabase = getServerSupabase();
    if (body.action === 'extend') {
      if (!isQuarterHour(body.to) || Date.parse(body.to) - Date.parse(loan.ends_at) > 31 * 86_400_000) return jsonError('invalid_input', 400);
      const { error } = await supabase.rpc('inv_extend_loan', { p_loan: id, p_to: body.to });
      if (error) {
        const code = loanErrorCode(error.message);
        if (code) return jsonError(code, 409);
        throw error;
      }
    } else {
      const allowed = body.action === 'cancel' ? ['requested', 'approved'] : ['approved', 'issued'];
      if (!allowed.includes(loan.status)) return jsonError('invalid_status', 409);
      const patch = body.action === 'cancel' ? { status: 'cancelled' } : { confirmed_at: new Date().toISOString() };
      const { error } = await supabase.from('inv_loans').update(patch).eq('id', id);
      if (error) throw error;
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'inventory/loans/[id]');
  }
}
