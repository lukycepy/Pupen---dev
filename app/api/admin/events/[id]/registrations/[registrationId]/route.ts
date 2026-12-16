import { NextResponse } from 'next/server';
import { shopOrderToken } from '@/lib/shop-tickets';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { ADMIN_REGISTRATION_COLUMNS, type AdminRegistration } from '@/lib/registrations';
import { loadTicketEvent, notifyPromotions, sendTicketMail, type TicketMailKind } from '@/lib/registrations-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; registrationId: string }> };

const ACTIONS = ['mark_paid', 'mark_refunded', 'cancel', 'promote', 'undo_check_in'] as const;
type Action = (typeof ACTIONS)[number];
const Body = z.object({ action: z.enum(ACTIONS) }).strict();

type Row = AdminRegistration & { ticket_token: string };

/** Povolený přechod a změna pro danou akci; null = v tomto stavu nelze. */
function transition(action: Action, r: Row): Record<string, unknown> | null {
  const now = new Date().toISOString();
  switch (action) {
    case 'mark_paid':
      // Zaplaceno (FIN-018 ruční párování): aktivuje vstupenku.
      if (r.payment_status !== 'unpaid' || r.status !== 'pending_payment') return null;
      return { status: 'confirmed', payment_status: 'paid', paid_at: now, confirmed_at: now };
    case 'mark_refunded':
      // Vráceno (FIN-030): registrace se ruší, uvolněné místo dostane náhradník.
      if (r.payment_status !== 'paid') return null;
      return { status: 'cancelled', payment_status: 'refunded', cancelled_at: r.cancelled_at ?? now, notify_promotion: false, refund_due_czk: null };
    case 'cancel':
      if (r.status === 'cancelled' || r.checked_in_at) return null;
      // Zrušení organizátorem u zaplacené registrace = k vrácení celá částka (EVT-018).
      return { status: 'cancelled', cancelled_at: now, notify_promotion: false, refund_due_czk: r.payment_status === 'paid' ? Number(r.amount_czk) : null };
    case 'promote':
      // Ruční posun z waitlistu i nad kapacitu (rozhodnutí organizátora).
      if (r.status !== 'waitlist') return null;
      return Number(r.amount_czk) > 0
        ? { status: 'pending_payment', payment_status: 'unpaid', promoted_at: now, confirmed_at: now }
        : { status: 'confirmed', payment_status: 'not_required', promoted_at: now, confirmed_at: now };
    case 'undo_check_in':
      if (!r.checked_in_at) return null;
      return { checked_in_at: null, checked_in_by: null };
  }
}

const MAIL: Partial<Record<Action, TicketMailKind>> = { mark_paid: 'paid', promote: 'promoted', cancel: 'cancelled', mark_refunded: 'cancelled' };

/** Správa jedné registrace: platba, zrušení, posun z waitlistu, oprava check-inu (EVT-005/013, FIN-018/030). */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id, registrationId } = await params;
    if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(registrationId).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { action } = parsed.data;

    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase
      .from('event_registrations')
      .select(`${ADMIN_REGISTRATION_COLUMNS}, ticket_token`)
      .eq('id', registrationId)
      .eq('event_id', id)
      .maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    const row = current as Row;
    if (row.anonymized_at) return jsonError('invalid_status', 409);
    // Vstupenka z e-shopu se platí a potvrzuje přes objednávku.
    if (parsed.data.action === 'mark_paid' && (await shopOrderToken(registrationId))) return jsonError('conflict', 409);
    const update = transition(action, row);
    if (!update) return jsonError('invalid_status', 409);

    // Podmíněný zápis: když se stav mezitím změnil (např. souběžný check-in), nic se nepřepíše.
    let query = supabase.from('event_registrations').update(update).eq('id', registrationId).eq('status', row.status).eq('payment_status', row.payment_status);
    query = row.checked_in_at ? query.eq('checked_in_at', row.checked_in_at) : query.is('checked_in_at', null);
    const { data, error } = await query.select(`${ADMIN_REGISTRATION_COLUMNS}, ticket_token`).maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('conflict', 409);
    const next = data as Row;

    const promoted = await notifyPromotions(id);
    const kind = MAIL[action];
    let mailed = false;
    if (kind) {
      const event = await loadTicketEvent(id);
      if (event) mailed = await sendTicketMail(kind, next, event);
    }

    await logAdminAction(ctx, {
      action: `event_registration.${action}`,
      targetType: 'event',
      targetId: id,
      oldValue: { registration_id: registrationId, status: row.status, payment_status: row.payment_status, checked_in_at: row.checked_in_at },
      newValue: { registration_id: registrationId, status: next.status, payment_status: next.payment_status, checked_in_at: next.checked_in_at },
      details: { mailed, promoted },
    });
    const { ticket_token: _token, ...item } = next;
    void _token;
    return NextResponse.json({ item: { ...item, amount_czk: Number(item.amount_czk) || 0 }, promoted }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/registrations/[registrationId]');
  }
}
