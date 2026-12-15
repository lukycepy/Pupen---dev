import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { TICKET_TOKEN_RE } from '@/lib/registrations';
import { getTicketByToken } from '@/lib/registrations-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({ rating: z.number().int().min(1).max(5), would_recommend: z.boolean().optional(), comment: z.string().trim().max(2000).default('') })
  .strict();

/**
 * Odpověď na dotazník zpětné vazby (EVT-031) přes tajný odkaz vstupenky: jedna odpověď na registraci,
 * jen potvrzená registrace, jen u akce se zapnutým dotazníkem a až po jejím začátku. Odpověď se v adminu
 * ukazuje bez jména.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TICKET_TOKEN_RE.test(token) || (await getModuleAccess('events')) !== 'ok') return jsonError('not_found', 404);
  if (!(req.headers.get('content-type') || '').startsWith('application/json')) return jsonError('invalid_input', 415);
  const ip = getClientIp(req.headers) || 'unknown';
  const limit = rateLimit(`ticket-feedback:${ip}`, 10, 10 * 60_000);
  if (!limit.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(limit.retryAfterSec) } });

  const raw = await req.text();
  if (raw.length > 8192) return jsonError('invalid_input', 413);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return jsonError('invalid_input', 400);
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) return jsonError('invalid_input', 400);

  try {
    const ticket = await getTicketByToken(token);
    if (!ticket || ticket.status !== 'confirmed' || !ticket.event.feedback_enabled) return jsonError('not_found', 404);
    if (Date.parse(ticket.event.starts_at) > Date.now()) return jsonError('too_early', 409);
    const { error } = await getServerSupabase().from('event_feedback').insert({
      event_id: ticket.event.id,
      registration_id: ticket.id,
      rating: parsed.data.rating,
      would_recommend: parsed.data.would_recommend ?? null,
      comment: parsed.data.comment,
    });
    if (error) {
      if (error.code === '23505') return jsonError('already_answered', 409);
      throw error;
    }
    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[tickets/feedback]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
