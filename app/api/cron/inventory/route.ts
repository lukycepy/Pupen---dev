import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { notify } from '@/lib/admin-tools-server';
import { acquireCronLock, cronAuthorized, inBatches, recordCronRun } from '@/lib/cron';
import { loadLoans, mailLoan, type MailKind } from '@/lib/inventory-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DAY = 86_400_000;

/** Každou hodinu: připomínka vyzvednutí den předem (INV-039) a vrácení den předem a po termínu (INV-011). */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const result = { pickup: 0, returnSoon: 0, overdue: 0, lowStock: 0 };
  try {
    const now = Date.now();
    const loans = await loadLoans();
    const due: { id: string; kind: MailKind; column: string; key: keyof typeof result }[] = [];
    const { data: sent, error } = await getServerSupabase().from('inv_loans').select('id, pickup_reminder_at, return_reminder_at, overdue_reminder_at').in('status', ['approved', 'issued']).limit(1000);
    if (error) throw error;
    const flags = new Map((sent ?? []).map((r) => [r.id as string, r]));
    for (const loan of loans) {
      const f = flags.get(loan.id);
      if (!f) continue;
      const toStart = Date.parse(loan.starts_at) - now;
      const toEnd = Date.parse(loan.ends_at) - now;
      if (loan.status === 'approved' && toStart > 0 && toStart <= DAY && !f.pickup_reminder_at) due.push({ id: loan.id, kind: 'pickup', column: 'pickup_reminder_at', key: 'pickup' });
      if (loan.status === 'issued' && toEnd > 0 && toEnd <= DAY && !f.return_reminder_at) due.push({ id: loan.id, kind: 'returnSoon', column: 'return_reminder_at', key: 'returnSoon' });
      if (loan.status === 'issued' && toEnd < 0 && !f.overdue_reminder_at) due.push({ id: loan.id, kind: 'overdue', column: 'overdue_reminder_at', key: 'overdue' });
    }
    await inBatches(due, 10, 1000, async (d) => {
      const loan = loans.find((l) => l.id === d.id)!;
      if (!(await mailLoan(loan, d.kind))) return;
      const { error: markError } = await getServerSupabase().from('inv_loans').update({ [d.column]: new Date().toISOString() }).eq('id', d.id);
      if (markError) throw markError;
      result[d.key]++;
    });
    // Nízký sklad spotřebního materiálu: jednou denně (6:00 UTC) upozornění správcům s oprávněním inventory.
    if (new Date().getUTCHours() === 6) {
      const { data: items } = await getServerSupabase().from('inv_items').select('name, quantity, min_quantity').eq('category', 'consumable').neq('status', 'retired').limit(2000);
      const low = (items ?? []).filter((i) => Number(i.min_quantity) > 0 && Number(i.quantity) < Number(i.min_quantity));
      if (low.length) {
        const { data: staff } = await getServerSupabase().from('profiles').select('id, role, module_permissions').in('role', ['admin', 'superadmin']).eq('is_active', true);
        const ids = (staff ?? []).filter((p) => p.role === 'superadmin' || (p.module_permissions as Record<string, string> | null)?.inventory).map((p) => p.id as string);
        await notify(ids, `Nízký sklad: ${low.slice(0, 5).map((i) => `${i.name} (${i.quantity}/${i.min_quantity})`).join(', ')}${low.length > 5 ? ` a dalších ${low.length - 5}` : ''}`, '/cs/admin?tab=inventory').catch(() => {});
        result.lowStock = low.length;
      }
    }
    await recordCronRun('inventory', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/inventory]', error instanceof Error ? error.message : error);
    await recordCronRun('inventory', false, result);
    return jsonError('server_error', 500);
  }
}
