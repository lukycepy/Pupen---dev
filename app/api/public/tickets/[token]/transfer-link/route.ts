import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { canTransfer } from '@/lib/event-extras';
import { loadEventExtrasAdmin } from '@/lib/event-extras-server';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { TICKET_TOKEN_RE } from '@/lib/registrations';
import { getTicketByToken } from '@/lib/registrations-server';
import { cancelTransfers, createTransfer } from '@/lib/ticket-transfer-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function guard(req: Request, token: string) {
  if (!TICKET_TOKEN_RE.test(token) || (await getModuleAccess('events')) !== 'ok') return jsonError('not_found', 404);
  if (!(req.headers.get('content-type') || '').startsWith('application/json') && req.method === 'POST') return jsonError('invalid_input', 415);
  if (!rateLimit(`ticket-transfer-link:${getClientIp(req.headers) ?? 'unknown'}`, 10, 10 * 60_000).ok) return jsonError('rate_limited', 429);
  const ticket = await getTicketByToken(token);
  if (!ticket) return jsonError('not_found', 404);
  return ticket;
}

/** Vytvoří jednorázový odkaz pro převod vstupenky (48 h). Starší nevyřízený odkaz tím přestane platit. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    const ticket = await guard(req, token);
    if (ticket instanceof Response) return ticket;
    if (!canTransfer(ticket, await loadEventExtrasAdmin(ticket.event.id))) return jsonError('transfer_not_allowed', 409);
    const { code, expiresAt } = await createTransfer(ticket.id);
    await logSystemAction({ action: 'event_registration.transfer_link_created', targetType: 'event', targetId: ticket.event.id, details: { registration_id: ticket.id } });
    return NextResponse.json({ ok: true, code, expiresAt }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[tickets/transfer-link]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}

/** Zruší nevyřízený převod; vstupenka zůstane původnímu držiteli. */
export async function DELETE(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    const ticket = await guard(req, token);
    if (ticket instanceof Response) return ticket;
    await cancelTransfers(ticket.id);
    await logSystemAction({ action: 'event_registration.transfer_link_cancelled', targetType: 'event', targetId: ticket.event.id, details: { registration_id: ticket.id } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[tickets/transfer-link]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
