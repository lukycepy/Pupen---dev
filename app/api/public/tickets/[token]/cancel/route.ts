import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { notify } from '@/lib/admin-tools-server';
import { getClientIp } from '@/lib/client-ip';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { TICKET_TOKEN_RE, refundDue } from '@/lib/registrations';
import { getTicketByToken, notifyPromotions, sendTicketMail } from '@/lib/registrations-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Samoobslužné zrušení registrace přes tajný odkaz vstupenky (EVT-007). Jen JSON (ochrana proti CSRF formulářem),
 * rate limit na IP. Uvolněné místo DB trigger předá prvnímu náhradníkovi a ten dostane e-mail (EVT-005).
 * Zaplacenou registraci lze zrušit také, vrácení peněz řeší organizátoři ručně (Admin → Akce → Účastníci).
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TICKET_TOKEN_RE.test(token) || (await getModuleAccess('events')) !== 'ok') return jsonError('not_found', 404);
  if (!(req.headers.get('content-type') || '').startsWith('application/json')) return jsonError('invalid_input', 415);

  const ip = getClientIp(req.headers) || 'unknown';
  const limit = rateLimit(`ticket-cancel:${ip}`, 10, 10 * 60_000);
  if (!limit.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(limit.retryAfterSec) } });

  try {
    const ticket = await getTicketByToken(token);
    if (!ticket) return jsonError('not_found', 404);
    if (ticket.status === 'cancelled') return jsonError('already_cancelled', 409);
    if (ticket.checked_in_at) return jsonError('already_checked_in', 409);
    if (Date.parse(ticket.event.starts_at) <= Date.now()) return jsonError('event_started', 409);

    const supabase = getServerSupabase();
    const { data, error } = await supabase
      .from('event_registrations')
      .update({
        status: 'cancelled',
        cancelled_at: new Date().toISOString(),
        notify_promotion: false,
        // EVT-018: u zaplacené registrace se podle pravidel akce spočítá vratka (vrací ji organizátor ručně).
        refund_due_czk: ticket.payment_status === 'paid' ? refundDue(ticket.event.registration_rules, ticket.amount_czk, ticket.event.starts_at) : null,
      })
      .eq('id', ticket.id)
      .neq('status', 'cancelled')
      .is('checked_in_at', null)
      .select('full_name, email, status, payment_status, amount_czk, variable_symbol, lang, custom_answers, ticket_token, refund_due_czk')
      .maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('already_cancelled', 409);

    const promoted = await notifyPromotions(ticket.event.id);
    await sendTicketMail('cancelled', data, ticket.event);
    // Admini a superadmini dostanou upozornění (zvoneček, případně e-mail), že čeká vratka.
    if (Number(data.refund_due_czk) > 0) {
      const { data: admins } = await supabase.from('profiles').select('id').in('role', ['admin', 'superadmin']).eq('is_active', true).limit(50);
      await notify((admins ?? []).map((a) => a.id as string), `Čeká na refund: ${Number(data.refund_due_czk)} Kč (${ticket.event.title_cs})`, '/cs/admin?tab=events').catch(() => {});
    }
    await logSystemAction({
      action: 'event_registration.self_cancelled',
      targetType: 'event',
      targetId: ticket.event.id,
      details: { registration_id: ticket.id, previous_status: ticket.status, payment_status: ticket.payment_status, promoted, refund_due_czk: data.refund_due_czk },
    });
    return NextResponse.json({ ok: true, promoted, refund_due_czk: data.refund_due_czk }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[tickets/cancel]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
