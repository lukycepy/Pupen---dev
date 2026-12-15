import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError, logSystemAction } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { getModuleAccess } from '@/lib/public-content';
import { rateLimit } from '@/lib/rate-limit';
import { TICKET_TOKEN_RE } from '@/lib/registrations';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Potvrzení uvolněného místa náhradníkem (EVT-006) přes tajný odkaz vstupenky. Jen JSON, rate limit na IP.
 * Potvrdit lze jen registraci s neprošlou lhůtou `confirm_by`; po lhůtě ji zruší cron.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TICKET_TOKEN_RE.test(token) || (await getModuleAccess('events')) !== 'ok') return jsonError('not_found', 404);
  if (!(req.headers.get('content-type') || '').startsWith('application/json')) return jsonError('invalid_input', 415);
  const ip = getClientIp(req.headers) || 'unknown';
  const limit = rateLimit(`ticket-confirm:${ip}`, 20, 10 * 60_000);
  if (!limit.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(limit.retryAfterSec) } });

  try {
    const now = new Date().toISOString();
    const { data, error } = await getServerSupabase()
      .from('event_registrations')
      .update({ confirmed_at: now })
      .eq('ticket_token', token)
      .in('status', ['confirmed', 'pending_payment'])
      .is('confirmed_at', null)
      .is('anonymized_at', null)
      .not('confirm_by', 'is', null)
      .gt('confirm_by', now)
      .select('id, event_id')
      .maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logSystemAction({ action: 'event_registration.confirmed_seat', targetType: 'event', targetId: data.event_id as string, details: { registration_id: data.id } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[tickets/confirm]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
