import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    action: z.enum(['refund', 'reject']),
    ids: z.array(z.string().uuid()).min(1).max(100),
    /** Důvod zamítnutí (zapíše se jen do auditu). */
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

type Row = { id: string; full_name: string; email: string; refund_due_czk: number | null; variable_symbol: string | null; cancelled_at: string | null; event: { title_cs: string } | null };

/** Přehled čekajících refundů (zrušené zaplacené registrace s nenulovou vratkou), nejstarší první. Oprávnění events/view. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'events', 'view');
    const { data, error } = await getServerSupabase()
      .from('event_registrations')
      .select('id, full_name, email, refund_due_czk, variable_symbol, cancelled_at, event:events(title_cs)')
      .eq('status', 'cancelled')
      .eq('payment_status', 'paid')
      .gt('refund_due_czk', 0)
      .order('cancelled_at', { ascending: true })
      .limit(500);
    if (error) throw error;
    return NextResponse.json({ items: (data ?? []) as unknown as Row[] }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/refunds');
  }
}

/**
 * Hromadné vyřízení refundů (max. 100): `refund` = vráceno (platba → refunded, vratka vynulována), `reject` = bez vratky
 * (vratka vynulována, platba zůstává `paid`, důvod do auditu). Zápis jen u řádků, které stále čekají na refund.
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { action, ids, reason } = parsed.data;
    if (action === 'reject' && !reason) return jsonError('reason_required', 400);
    const patch = action === 'refund' ? { payment_status: 'refunded', refund_due_czk: null } : { refund_due_czk: null };
    const { data, error } = await getServerSupabase().from('event_registrations').update(patch).in('id', ids).eq('status', 'cancelled').eq('payment_status', 'paid').gt('refund_due_czk', 0).select('id, refund_due_czk');
    if (error) throw error;
    await logAdminAction(ctx, { action: action === 'refund' ? 'event_registration.refund_bulk' : 'event_registration.refund_rejected', targetType: 'event_registration', details: { requested: ids.length, changed: data?.length ?? 0, ...(reason ? { reason } : {}) } });
    return NextResponse.json({ ok: true, changed: data?.length ?? 0 }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/refunds');
  }
}
