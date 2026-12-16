import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { TOKEN_RE } from '@/lib/newsletter-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Potvrzení odběru jen přes POST (skenery odkazů v poště nic nepotvrdí). Spustí uvítací sérii. */
export async function POST(req: Request) {
  if (!rateLimit(`nl-ok:${getClientIp(req.headers) ?? 'unknown'}`, 20, 60_000).ok) return jsonError('rate_limited', 429);
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!TOKEN_RE.test(token)) return jsonError('not_found', 404);
  const now = new Date().toISOString();
  const { data, error } = await getServerSupabase().from('nl_subscribers').update({ status: 'active', confirmed_at: now, welcome_step: 0, welcome_next_at: now }).eq('token', token).in('status', ['pending', 'unsubscribed', 'inactive']).select('id');
  if (error) return jsonError('server_error', 500);
  return data.length ? NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS }) : jsonError('not_found', 404);
}
