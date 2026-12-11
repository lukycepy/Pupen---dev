import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { getPublishedEvent } from '@/lib/events/live';
import { ticketsMatch, normalizeTicket } from '@/lib/events/raffle';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { isUuid } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?event=<uuid>&ticket=<číslo> → { result: 'won' | 'not_won' | 'not_drawn', prizes } */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const id = u.searchParams.get('event') || '';
  const ticket = normalizeTicket(u.searchParams.get('ticket'));
  if (!isUuid(id) || !ticket || ticket.length > 40) return NextResponse.json({ ok: false, error: 'INVALID_INPUT' }, { status: 400 });
  const rl = await rateLimit({ bucket: 'raffle_check', key: getClientIp(req) || 'unknown', windowMs: 60_000, max: 30 });
  if (!rl.ok) return NextResponse.json({ ok: false, error: 'TOO_MANY' }, { status: 429 });
  if (!(await getPublishedEvent(id))) return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
  const r = await getServerSupabase().from('event_raffle_prizes').select('prize_name, donor, winning_ticket_number, status').eq('event_id', id);
  const rows = r.data || [];
  const won = rows.filter((p) => p.status !== 'pending' && ticketsMatch(p.winning_ticket_number, ticket));
  const result = won.length ? 'won' : rows.some((p) => p.status === 'pending') ? 'not_drawn' : 'not_won';
  return NextResponse.json({ ok: true, result, prizes: won.map((p) => ({ prize_name: p.prize_name, donor: p.donor, status: p.status })) }, { headers: { 'Cache-Control': 'no-store' } });
}
