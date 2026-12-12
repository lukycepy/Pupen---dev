import { getServerSupabase } from '@/lib/supabase-server';
import { assignGroupToTable } from './seating';

export const BOOKING_STATUSES = ['pending', 'confirmed', 'rejected', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export type TableBooking = {
  id: string;
  event_id: string;
  table_id: string | null;
  group_name: string;
  contact_name: string;
  contact_email: string;
  seats_requested: number;
  whole_table: boolean;
  note: string | null;
  status: BookingStatus;
  created_at: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Validace veřejné žádosti o rezervaci stolu / míst pro skupinu. */
export function parseBookingRequest(b: Record<string, unknown>) {
  const group_name = clip(b.group_name, 80);
  const contact_name = clip(b.contact_name, 80);
  const contact_email = clip(b.contact_email, 160).toLowerCase();
  const seats = Math.trunc(Number(b.seats_requested));
  if (!group_name || !contact_name || !EMAIL_RE.test(contact_email)) return null;
  if (!Number.isInteger(seats) || seats < 1 || seats > 40) return null;
  return {
    group_name,
    contact_name,
    contact_email,
    seats_requested: seats,
    whole_table: !!b.whole_table,
    note: String(b.note ?? '').trim().slice(0, 500) || null,
    table_id: typeof b.table_id === 'string' && /^[0-9a-f-]{36}$/i.test(b.table_id) ? b.table_id : null,
  };
}

export async function createBooking(eventId: string, input: NonNullable<ReturnType<typeof parseBookingRequest>>, userId: string | null) {
  const sb = getServerSupabase();
  if (input.table_id) {
    const t = await sb.from('event_tables').select('id, event_id, status').eq('id', input.table_id).maybeSingle();
    if (t.error) throw t.error;
    const row = t.data as { event_id: string; status: string } | null;
    if (!row || row.event_id !== eventId) throw new Error('NOT_FOUND');
    if (row.status !== 'available') throw new Error('TABLE_UNAVAILABLE');
  }
  const r = await sb.from('event_table_bookings').insert({ event_id: eventId, ...input, user_id: userId }).select('id').single();
  if (r.error) throw r.error;
  return (r.data as { id: string }).id;
}

/**
 * Rozhodnutí správce. Potvrzení se stolem: celý stůl se označí jako rezervovaný
 * a hosté skupiny ze seznamu hostů se k němu rovnou usadí.
 */
export async function decideBooking(id: string, status: BookingStatus, tableId: string | null, adminEmail: string | null) {
  const sb = getServerSupabase();
  const cur = await sb.from('event_table_bookings').select('*').eq('id', id).maybeSingle();
  if (cur.error) throw cur.error;
  const b = cur.data as TableBooking | null;
  if (!b) throw new Error('NOT_FOUND');
  const table = tableId || b.table_id;
  const upd = await sb.from('event_table_bookings').update({ status, table_id: table, decided_by_email: adminEmail, decided_at: new Date().toISOString() }).eq('id', id);
  if (upd.error) throw upd.error;
  let seated = 0;
  if (status === 'confirmed') await ensureBookingGuests(b);
  if (status === 'confirmed' && table) {
    if (b.whole_table) {
      const t = await sb.from('event_tables').update({ status: 'reserved' }).eq('id', table).eq('event_id', b.event_id);
      if (t.error) throw t.error;
    }
    seated = await assignGroupToTable(b.event_id, b.group_name, table);
  }
  return { seated };
}

/** Pro potvrzenou rezervaci doplní do seznamu hostů tolik osob, kolik míst skupina chtěla (jména lze upravit později). */
export async function ensureBookingGuests(b: TableBooking) {
  const sb = getServerSupabase();
  const existing = await sb.from('event_guestlist').select('id', { count: 'exact', head: true }).eq('booking_id', b.id);
  if (existing.error) throw existing.error;
  const have = existing.count || 0;
  const rows = Array.from({ length: Math.max(0, b.seats_requested - have) }, (_, i) => ({
    event_id: b.event_id,
    booking_id: b.id,
    group_name: b.group_name,
    guest_name: have === 0 && i === 0 ? b.contact_name : `${b.group_name} #${have + i + 1}`,
    guest_email: have === 0 && i === 0 ? b.contact_email : null,
  }));
  if (!rows.length) return 0;
  const r = await sb.from('event_guestlist').insert(rows);
  if (r.error) throw r.error;
  return rows.length;
}
