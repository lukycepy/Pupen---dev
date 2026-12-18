import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { TOKEN_RE } from '@/lib/newsletter-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Odhlášení jedním klikem (RFC 8058). Platí i při skrytém modulu, ať se jde vždy odhlásit. */
export async function POST(req: Request) {
  if (!rateLimit(`unsub:${getClientIp(req.headers) ?? 'unknown'}`, 30, 3_600_000).ok) return jsonError('rate_limited', 429);
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!TOKEN_RE.test(token)) return jsonError('not_found', 404);
  const db = getServerSupabase();
  const { data, error } = await db.from('nl_subscribers').update({ status: 'unsubscribed', welcome_next_at: null }).eq('token', token).select('id');
  if (error) return jsonError('server_error', 500);
  if (!data.length) return jsonError('not_found', 404);
  // Statistika odhlášení u poslední doručené zprávy (COM-011).
  const last = await db.from('nl_sends').select('id').eq('subscriber_id', data[0].id).eq('status', 'sent').order('sent_at', { ascending: false }).limit(1).maybeSingle();
  if (last.data) await db.from('nl_sends').update({ unsubscribed_at: new Date().toISOString() }).eq('id', last.data.id);
  return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
}
