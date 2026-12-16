import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Plán a skutečnost rozpočtu jedné akce (EVT-026); upravuje se v modulu Finance. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireModulePermission(req, 'finance', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('invalid', 400);
    const db = getServerSupabase();
    const [budgets, tx] = await Promise.all([db.from('fin_budgets').select('category, planned').eq('event_id', id), db.from('fin_transactions').select('amount').eq('event_id', id).limit(5000)]);
    for (const r of [budgets, tx]) if (r.error) throw r.error;
    const sum = (list: number[]) => Math.round(list.reduce((a, b) => a + b, 0) * 100) / 100;
    const amounts = (tx.data ?? []).map((t) => Number(t.amount));
    return NextResponse.json(
      { planned: sum((budgets.data ?? []).map((b) => Number(b.planned))), income: sum(amounts.filter((a) => a > 0)), expense: -sum(amounts.filter((a) => a < 0)) },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/events/budget');
  }
}
