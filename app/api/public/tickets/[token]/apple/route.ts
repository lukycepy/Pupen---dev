import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { buildPkpass } from '@/lib/apple-wallet';
import { TICKET_TOKEN_RE } from '@/lib/registrations';
import { getTicketByToken } from '@/lib/registrations-server';
import { rateLimit } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/client-ip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Vstupenka jako Apple Wallet (.pkpass). Přístup jen přes tajný token vstupenky, jen potvrzená vstupenka. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TICKET_TOKEN_RE.test(token)) return jsonError('not_found', 404);
  if (!rateLimit(`ticket-apple:${getClientIp(req.headers) ?? 'unknown'}`, 30, 60_000).ok) return jsonError('rate_limited', 429);
  try {
    const ticket = await getTicketByToken(token);
    if (!ticket || ticket.status !== 'confirmed') return jsonError('not_found', 404);
    const pkpass = await buildPkpass({ kind: 'ticket', serial: `ticket_${ticket.id}`, title: ticket.event.title_cs, subtitle: 'Vstupenka', barcode: ticket.ticket_token });
    if (!pkpass) return jsonError('not_found', 404);
    return new NextResponse(new Uint8Array(pkpass), { headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex', 'Content-Type': 'application/vnd.apple.pkpass', 'Content-Disposition': 'attachment; filename="pupen-vstupenka.pkpass"' } });
  } catch (error) {
    console.error('[tickets/apple]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
