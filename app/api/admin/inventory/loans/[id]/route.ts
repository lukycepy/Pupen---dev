import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { DEPOSIT_STATES, type LoanStatus } from '@/lib/inventory';
import { loadLoans, mailLoan } from '@/lib/inventory-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    action: z.enum(['approve', 'reject', 'issue', 'return', 'cancel', 'deposit']),
    training_confirmed: z.boolean().optional(),
    deposit_state: z.enum(DEPOSIT_STATES).optional(),
    notes: z.array(z.object({ item_id: uuidSchema, note: z.string().trim().max(500) }).strict()).max(50).optional(),
  })
  .strict();

const FROM: Record<string, LoanStatus[]> = { approve: ['requested'], reject: ['requested'], issue: ['approved'], return: ['issued'], cancel: ['requested', 'approved'] };
const TO: Record<string, LoanStatus> = { approve: 'approved', reject: 'rejected', issue: 'issued', return: 'returned', cancel: 'cancelled' };

/** Schvalovací workflow, vydání a vrácení s kaucí a stavem věcí (INV-005/007/008/009/023). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'inventory', 'edit');
    const { id } = await params;
    const [loan] = uuidSchema.safeParse(id).success ? await loadLoans({ id }) : [];
    if (!loan) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const supabase = getServerSupabase();
    const patch: Record<string, unknown> = {};
    if (body.action !== 'deposit') {
      if (!FROM[body.action].includes(loan.status)) return jsonError('invalid_status', 409);
      if (body.action === 'approve' && loan.items.some((i) => i.requires_training) && !body.training_confirmed) return jsonError('training_required', 409);
      patch.status = TO[body.action];
      if (body.action === 'issue') patch.issued_at = new Date().toISOString();
      if (body.action === 'return') patch.returned_at = new Date().toISOString();
    }
    if (body.deposit_state) patch.deposit_state = body.deposit_state;
    if (Object.keys(patch).length) {
      const { error } = await supabase.from('inv_loans').update(patch).eq('id', id).eq('status', loan.status);
      if (error) throw error;
    }
    for (const n of body.notes ?? []) {
      const { error } = await supabase.from('inv_loan_items').update({ condition_note: n.note }).eq('loan_id', id).eq('item_id', n.item_id);
      if (error) throw error;
    }
    await logAdminAction(ctx, { action: 'inventory.loan', targetType: 'inventory_loan', targetId: id, details: { action: body.action } });
    if (body.action === 'approve' || body.action === 'reject') await mailLoan(loan, body.action === 'approve' ? 'approved' : 'rejected');
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/inventory/loans/[id]');
  }
}
