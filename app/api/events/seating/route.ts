import { NextResponse } from 'next/server';
import { getPublishedEvent } from '@/lib/events/live';
import { isSeatingEnabled, loadSeatingMap } from '@/lib/events/seating';
import { createBooking, parseBookingRequest } from '@/lib/events/table-booking';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { isUuid, routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?event=<uuid> → mapa stolů podle zón s volnými místy (bez jmen hostů). */
export async function GET(req: Request) {
  try {
    const eventId = new URL(req.url).searchParams.get('event') || '';
    if (!isUuid(eventId)) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    const rl = await rateLimit({ bucket: 'event_seating_get', key: getClientIp(req) || 'unknown', windowMs: 60_000, max: 60 });
    if (!rl.ok) return NextResponse.json({ error: 'TOO_MANY' }, { status: 429 });
    if (!(await getPublishedEvent(eventId))) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    const enabled = await isSeatingEnabled(eventId);
    return NextResponse.json({ ok: true, enabled, tables: enabled ? await loadSeatingMap(eventId) : [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { event, group_name, contact_name, contact_email, seats_requested, whole_table?, table_id?, note? } → žádost o rezervaci. */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const eventId = isUuid(b.event) ? b.event : null;
    if (!eventId) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    const rl = await rateLimit({ bucket: 'event_table_booking', key: `${getClientIp(req) || 'unknown'}:${eventId}`, windowMs: 60 * 60_000, max: 5 });
    if (!rl.ok) return NextResponse.json({ error: 'TOO_MANY' }, { status: 429 });
    if (!(await getPublishedEvent(eventId))) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    if (!(await isSeatingEnabled(eventId))) return NextResponse.json({ error: 'SEATING_DISABLED' }, { status: 409 });
    const input = parseBookingRequest(b);
    if (!input) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    const id = await createBooking(eventId, input, null);
    return NextResponse.json({ ok: true, id, status: 'pending' });
  } catch (e) {
    return routeError(e);
  }
}
