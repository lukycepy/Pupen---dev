import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { TICKET_TOKEN_RE } from '@/lib/registrations';
import { getTicketByToken } from '@/lib/registrations-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ block_id: uuidSchema, join: z.boolean() }).strict();

/** Přihlášení / odhlášení bloku programu přes tajný odkaz vstupenky (EVT-023). Pravidla hlídá set_block_signup(). */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TICKET_TOKEN_RE.test(token) || (await getModuleAccess('events')) !== 'ok') return jsonError('not_found', 404);
  if (!(req.headers.get('content-type') || '').startsWith('application/json')) return jsonError('invalid_input', 415);
  if (!rateLimit(`ticket-blocks:${getClientIp(req.headers) ?? 'unknown'}`, 30, 60_000).ok) return jsonError('rate_limited', 429);
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError('invalid_input', 400);
  try {
    const ticket = await getTicketByToken(token);
    if (!ticket) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().rpc('set_block_signup', { p_registration: ticket.id, p_block: parsed.data.block_id, p_join: parsed.data.join });
    if (error) throw error;
    if (data !== 'ok') return jsonError(String(data), data === 'not_found' ? 404 : 409);
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[tickets/blocks]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
