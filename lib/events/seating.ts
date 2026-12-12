import { getServerSupabase } from '@/lib/supabase-server';

export const TABLE_ZONES = ['main_hall', 'balcony', 'vip'] as const;
export const TABLE_STATUSES = ['available', 'reserved', 'blocked'] as const;
export type TableZone = (typeof TABLE_ZONES)[number];
export type TableStatus = (typeof TABLE_STATUSES)[number];

export type EventTable = {
  id: string;
  event_id: string;
  table_number: number;
  label: string | null;
  capacity: number;
  zone: TableZone;
  pos_x: number;
  pos_y: number;
  status: TableStatus;
};
export type EventSeat = { id: string; event_id: string; table_id: string; seat_number: number; guest_id: string };

/** Veřejný pohled na stůl – bez jmen hostů. */
export type PublicTable = Pick<EventTable, 'id' | 'table_number' | 'label' | 'capacity' | 'zone' | 'pos_x' | 'pos_y' | 'status'> & { occupied: number; free: number };

export const clampPos = (v: unknown) => Math.min(100, Math.max(0, Math.round(Number(v) || 0)));

export function normalizeTableInput(b: Record<string, unknown>) {
  const tableNumber = Math.trunc(Number(b.table_number));
  const capacity = Math.trunc(Number(b.capacity));
  const zone = String(b.zone || 'main_hall');
  const status = String(b.status || 'available');
  if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 9999) return null;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 40) return null;
  if (!(TABLE_ZONES as readonly string[]).includes(zone) || !(TABLE_STATUSES as readonly string[]).includes(status)) return null;
  return {
    table_number: tableNumber,
    label: String(b.label ?? '').trim().slice(0, 80) || null,
    capacity,
    zone: zone as TableZone,
    pos_x: clampPos(b.pos_x),
    pos_y: clampPos(b.pos_y),
    status: status as TableStatus,
  };
}

export async function isSeatingEnabled(eventId: string) {
  const r = await getServerSupabase().from('events').select('seating_enabled').eq('id', eventId).maybeSingle();
  return !r.error && !!(r.data as { seating_enabled?: boolean } | null)?.seating_enabled;
}

/** Spojí stoly s obsazeností míst. */
export function withOccupancy(tables: EventTable[], seats: Pick<EventSeat, 'table_id'>[]): PublicTable[] {
  const used = new Map<string, number>();
  for (const s of seats) used.set(s.table_id, (used.get(s.table_id) || 0) + 1);
  return tables.map((t) => {
    const occupied = used.get(t.id) || 0;
    const free = t.status === 'available' ? Math.max(0, t.capacity - occupied) : 0;
    return { id: t.id, table_number: t.table_number, label: t.label, capacity: t.capacity, zone: t.zone, pos_x: t.pos_x, pos_y: t.pos_y, status: t.status, occupied, free };
  });
}

export async function loadSeatingMap(eventId: string) {
  const sb = getServerSupabase();
  const [t, s] = await Promise.all([
    sb.from('event_tables').select('*').eq('event_id', eventId).order('table_number'),
    sb.from('event_seats').select('table_id').eq('event_id', eventId),
  ]);
  if (t.error) throw t.error;
  if (s.error) throw s.error;
  return withOccupancy((t.data || []) as EventTable[], (s.data || []) as EventSeat[]);
}

/** První volná čísla míst u stolu. */
export function freeSeatNumbers(capacity: number, taken: number[], count: number) {
  const set = new Set(taken);
  const out: number[] = [];
  for (let n = 1; n <= capacity && out.length < count; n += 1) if (!set.has(n)) out.push(n);
  return out;
}

/** Usadí hosta na konkrétní nebo první volné místo stolu (případné staré místo uvolní). */
export async function assignSeat(guestId: string, tableId: string, seatNumber?: number | null) {
  const sb = getServerSupabase();
  const [tbl, g, seats] = await Promise.all([
    sb.from('event_tables').select('id, event_id, capacity').eq('id', tableId).maybeSingle(),
    sb.from('event_guestlist').select('id, event_id').eq('id', guestId).maybeSingle(),
    sb.from('event_seats').select('seat_number, guest_id').eq('table_id', tableId),
  ]);
  for (const r of [tbl, g, seats]) if (r.error) throw r.error;
  const table = tbl.data as { id: string; event_id: string; capacity: number } | null;
  const guest = g.data as { id: string; event_id: string } | null;
  if (!table || !guest || table.event_id !== guest.event_id) throw new Error('NOT_FOUND');
  const rows = ((seats.data || []) as Array<{ seat_number: number; guest_id: string }>).filter((x) => x.guest_id !== guestId);
  const n = seatNumber && seatNumber >= 1 && seatNumber <= table.capacity ? seatNumber : freeSeatNumbers(table.capacity, rows.map((x) => x.seat_number), 1)[0];
  if (!n || rows.some((x) => x.seat_number === n)) throw new Error('SEAT_TAKEN');
  const del = await sb.from('event_seats').delete().eq('guest_id', guestId);
  if (del.error) throw del.error;
  const ins = await sb.from('event_seats').insert({ event_id: table.event_id, table_id: tableId, seat_number: n, guest_id: guestId });
  if (ins.error) throw (ins.error as { code?: string }).code === '23505' ? new Error('SEAT_TAKEN') : ins.error;
  return n;
}

/** Usadí neusazené hosty skupiny ke stolu (kolik se vejde). Vrací počet usazených. */
export async function assignGroupToTable(eventId: string, groupName: string, tableId: string) {
  const sb = getServerSupabase();
  const [tbl, guests, seats] = await Promise.all([
    sb.from('event_tables').select('id, event_id, capacity').eq('id', tableId).maybeSingle(),
    sb.from('event_guestlist').select('id').eq('event_id', eventId).eq('group_name', groupName).order('created_at'),
    sb.from('event_seats').select('table_id, seat_number, guest_id').eq('event_id', eventId),
  ]);
  for (const r of [tbl, guests, seats]) if (r.error) throw r.error;
  const table = tbl.data as { id: string; event_id: string; capacity: number } | null;
  if (!table || table.event_id !== eventId) throw new Error('NOT_FOUND');
  const all = (seats.data || []) as Array<{ table_id: string; seat_number: number; guest_id: string }>;
  const seated = new Set(all.map((s) => s.guest_id));
  const waiting = ((guests.data || []) as Array<{ id: string }>).filter((x) => !seated.has(x.id));
  const free = freeSeatNumbers(table.capacity, all.filter((s) => s.table_id === tableId).map((s) => s.seat_number), waiting.length);
  const rows = free.map((n, i) => ({ event_id: eventId, table_id: tableId, seat_number: n, guest_id: waiting[i].id }));
  if (!rows.length) return 0;
  const ins = await sb.from('event_seats').insert(rows);
  if (ins.error) throw (ins.error as { code?: string }).code === '23505' ? new Error('SEAT_TAKEN') : ins.error;
  return rows.length;
}
