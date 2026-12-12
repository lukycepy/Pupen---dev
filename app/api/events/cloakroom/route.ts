import { NextResponse } from 'next/server';
import { getPublishedEvent } from '@/lib/events/live';
import { getCloakroomTicketByToken, isCloakroomEnabled, isCloakroomToken, issueCloakroomTicket } from '@/lib/events/cloakroom';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { isUuid, routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const publicView = (t: { ticket_number: number; token: string; status: string; event_id: string; created_at: string }) => ({
  number: t.ticket_number,
  token: t.token,
  status: t.status,
  event_id: t.event_id,
  created_at: t.created_at,
});

/** GET ?token=<token> → stav šatního lístku (číslo, stav). Token zná jen jeho držitel. */
export async function GET(req: Request) {
  try {
    const token = new URL(req.url).searchParams.get('token') || '';
    if (!isCloakroomToken(token)) return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404, headers: NO_STORE });
    const rl = await rateLimit({ bucket: 'cloakroom_get', key: getClientIp(req) || 'unknown', windowMs: 60_000, max: 60 });
    if (!rl.ok) return NextResponse.json({ ok: false, error: 'TOO_MANY' }, { status: 429 });
    const t = await getCloakroomTicketByToken(token);
    if (!t) return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404, headers: NO_STORE });
    return NextResponse.json({ ok: true, ticket: publicView(t) }, { headers: NO_STORE });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { event, name? } → vydá nový digitální šatní lístek (jen když ho správce u akce zapnul). */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as { event?: unknown; name?: unknown };
    const eventId = typeof b.event === 'string' && isUuid(b.event) ? b.event : null;
    if (!eventId) return NextResponse.json({ ok: false, error: 'INVALID_INPUT' }, { status: 400 });
    const rl = await rateLimit({ bucket: 'cloakroom_issue', key: `${getClientIp(req) || 'unknown'}:${eventId}`, windowMs: 10 * 60_000, max: 6 });
    if (!rl.ok) return NextResponse.json({ ok: false, error: 'TOO_MANY' }, { status: 429 });
    if (!(await getPublishedEvent(eventId))) return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
    if (!(await isCloakroomEnabled(eventId))) return NextResponse.json({ ok: false, error: 'CLOAKROOM_DISABLED' }, { status: 409 });
    const name = String(b.name ?? '').trim().slice(0, 80) || null;
    const t = await issueCloakroomTicket(eventId, name);
    return NextResponse.json({ ok: true, ticket: publicView(t) }, { headers: NO_STORE });
  } catch (e) {
    return routeError(e);
  }
}
