import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { assignGroupToTable, assignSeat, normalizeTableInput, withOccupancy, type EventSeat, type EventTable } from '@/lib/events/seating';
import { BOOKING_STATUSES, decideBooking, type BookingStatus } from '@/lib/events/table-booking';
import { checkInPatch, guestlistCsv, loadGuestlist, normalizeGuestInput, parseGuestLines } from '@/lib/events/guestlist';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET = seznam akcí; ?event=<uuid> = stoly, hosté a rezervace; &format=csv = export seznamu hostů. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'ball', 'view');
    const sb = getServerSupabase();
    const sp = new URL(req.url).searchParams;
    const id = sp.get('event');
    if (!id) {
      const r = await sb.from('events').select('id, title, date').order('date', { ascending: false }).limit(100);
      if (r.error) throw r.error;
      return NextResponse.json({ ok: true, events: r.data || [] });
    }
    if (!isUuid(id)) return badRequest('INVALID_ID');
    if (sp.get('format') === 'csv') {
      const rows = await loadGuestlist(id);
      return new NextResponse(guestlistCsv(rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="hoste-${id.slice(0, 8)}.csv"`, 'Cache-Control': 'no-store' } });
    }
    const [ev, tables, seats, bookings, guests] = await Promise.all([
      sb.from('events').select('seating_enabled').eq('id', id).maybeSingle(),
      sb.from('event_tables').select('*').eq('event_id', id).order('table_number'),
      sb.from('event_seats').select('table_id').eq('event_id', id),
      sb.from('event_table_bookings').select('*').eq('event_id', id).order('created_at', { ascending: false }).limit(500),
      loadGuestlist(id),
    ]);
    for (const r of [tables, seats, bookings]) if (r.error) throw r.error;
    return NextResponse.json({
      ok: true,
      seating_enabled: !ev.error && !!(ev.data as { seating_enabled?: boolean } | null)?.seating_enabled,
      tables: withOccupancy((tables.data || []) as EventTable[], (seats.data || []) as EventSeat[]),
      bookings: bookings.data || [],
      guests,
    });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action, event_id?, id?, ... } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'ball', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sb = getServerSupabase();
    const action = String(b.action || '');
    const id = isUuid(b.id) ? b.id : null;
    const eventId = isUuid(b.event_id) ? b.event_id : null;
    const email = user.email || null;
    const audit = (extra = '') => writeAdminAudit({ adminEmail: user.email, action: `BALL:${action}`, targetId: id || eventId || extra });
    const ok = async (extra: Record<string, unknown> = {}) => {
      await audit();
      return NextResponse.json({ ok: true, ...extra });
    };

    if (action === 'seating_toggle') {
      if (!eventId) return badRequest('INVALID_ID');
      const r = await sb.from('events').update({ seating_enabled: !!b.enabled }).eq('id', eventId);
      if (r.error) throw r.error;
      return ok();
    }
    if (action === 'table_save') {
      const row = normalizeTableInput(b);
      if (!row || (!id && !eventId)) return badRequest('INVALID_INPUT');
      const r = id ? await sb.from('event_tables').update(row).eq('id', id) : await sb.from('event_tables').insert({ ...row, event_id: eventId });
      if (r.error) return (r.error as { code?: string }).code === '23505' ? NextResponse.json({ error: 'TABLE_NUMBER_TAKEN' }, { status: 409 }) : routeError(r.error);
      return ok();
    }
    if (action === 'table_delete' || action === 'guest_delete') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from(action === 'table_delete' ? 'event_tables' : 'event_guestlist').delete().eq('id', id);
      if (r.error) throw r.error;
      return ok();
    }
    if (action === 'guest_save') {
      const row = normalizeGuestInput(b);
      if (!row || (!id && !eventId)) return badRequest('INVALID_INPUT');
      const r = id ? await sb.from('event_guestlist').update(row).eq('id', id) : await sb.from('event_guestlist').insert({ ...row, event_id: eventId });
      if (r.error) throw r.error;
      return ok();
    }
    if (action === 'guest_import') {
      if (!eventId) return badRequest('INVALID_ID');
      const rows = parseGuestLines(b.lines).map((g) => ({ ...g, event_id: eventId }));
      if (!rows.length) return badRequest('INVALID_INPUT');
      const r = await sb.from('event_guestlist').insert(rows);
      if (r.error) throw r.error;
      return ok({ imported: rows.length });
    }
    if (action === 'guest_checkin') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from('event_guestlist').update(checkInPatch(b.checked_in !== false, email)).eq('id', id).select('guest_name, checked_in_at').maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
      return ok({ guest: r.data });
    }
    if (action === 'seat_assign') {
      if (!id || !isUuid(b.table_id)) return badRequest('INVALID_INPUT');
      const n = Number(b.seat_number);
      const seat = await assignSeat(id, b.table_id, Number.isInteger(n) && n > 0 ? n : null);
      return ok({ seat_number: seat });
    }
    if (action === 'seat_clear') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from('event_seats').delete().eq('guest_id', id);
      if (r.error) throw r.error;
      return ok();
    }
    if (action === 'group_assign') {
      const group = String(b.group_name ?? '').trim();
      if (!eventId || !group || !isUuid(b.table_id)) return badRequest('INVALID_INPUT');
      return ok({ seated: await assignGroupToTable(eventId, group, b.table_id) });
    }
    if (action === 'booking_decide') {
      const status = String(b.status || '') as BookingStatus;
      if (!id || !(BOOKING_STATUSES as readonly string[]).includes(status)) return badRequest('INVALID_INPUT');
      const res = await decideBooking(id, status, isUuid(b.table_id) ? b.table_id : null, email);
      return ok(res);
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
