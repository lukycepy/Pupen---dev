import { getServerSupabase } from '@/lib/supabase-server';

export type Guest = {
  id: string;
  event_id: string;
  guest_name: string;
  guest_email: string | null;
  group_name: string | null;
  is_vip: boolean;
  vip_note: string | null;
  booking_id: string | null;
  checked_in_at: string | null;
  checked_in_by_email: string | null;
  created_at: string;
};
export type GuestWithSeat = Guest & { table_number: number | null; table_label: string | null; seat_number: number | null; table_id: string | null };

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n) || null;

export function normalizeGuestInput(b: Record<string, unknown>) {
  const name = clip(b.guest_name, 120);
  if (!name) return null;
  const email = clip(b.guest_email, 160);
  return {
    guest_name: name,
    guest_email: email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email.toLowerCase() : null,
    group_name: clip(b.group_name, 80),
    is_vip: !!b.is_vip,
    vip_note: clip(b.vip_note, 300),
  };
}

/** Hromadný import z textu: jeden host na řádek, „Jméno; e-mail; skupina; VIP“. */
export function parseGuestLines(raw: unknown) {
  return String(raw ?? '')
    .split(/\r?\n/)
    .map((line) => line.split(/[;\t]/).map((x) => x.trim()))
    .filter((p) => p[0])
    .slice(0, 1000)
    .map((p) => normalizeGuestInput({ guest_name: p[0], guest_email: p[1], group_name: p[2], is_vip: /^(vip|1|ano|yes|true)$/i.test(p[3] || '') }))
    .filter((g): g is NonNullable<typeof g> => !!g);
}

export async function loadGuestlist(eventId: string): Promise<GuestWithSeat[]> {
  const sb = getServerSupabase();
  const [g, s, t] = await Promise.all([
    sb.from('event_guestlist').select('*').eq('event_id', eventId).order('guest_name').limit(5000),
    sb.from('event_seats').select('guest_id, table_id, seat_number').eq('event_id', eventId),
    sb.from('event_tables').select('id, table_number, label').eq('event_id', eventId),
  ]);
  for (const r of [g, s, t]) if (r.error) throw r.error;
  const tables = new Map(((t.data || []) as Array<{ id: string; table_number: number; label: string | null }>).map((x) => [x.id, x]));
  const seats = new Map(((s.data || []) as Array<{ guest_id: string; table_id: string; seat_number: number }>).map((x) => [x.guest_id, x]));
  return ((g.data || []) as Guest[]).map((x) => {
    const seat = seats.get(x.id);
    const tbl = seat ? tables.get(seat.table_id) : undefined;
    return { ...x, table_id: seat?.table_id || null, seat_number: seat?.seat_number ?? null, table_number: tbl?.table_number ?? null, table_label: tbl?.label ?? null };
  });
}

/** Filtrování pro rychlé vyhledávání u vstupu (jméno, e-mail, skupina, číslo stolu). */
export function filterGuests(rows: GuestWithSeat[], query: string, vipOnly = false) {
  const q = query.trim().toLowerCase();
  return rows.filter((g) => (!vipOnly || g.is_vip) && (!q || [g.guest_name, g.guest_email, g.group_name, g.table_number != null ? `stůl ${g.table_number}` : '', g.table_number != null ? String(g.table_number) : ''].some((v) => String(v || '').toLowerCase().includes(q))));
}

export function checkInPatch(checkedIn: boolean, adminEmail: string | null) {
  return checkedIn ? { checked_in_at: new Date().toISOString(), checked_in_by_email: adminEmail } : { checked_in_at: null, checked_in_by_email: null };
}

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // ochrana proti CSV injection v Excelu
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function guestlistCsv(rows: GuestWithSeat[]) {
  const head = ['Jméno', 'E-mail', 'Skupina', 'VIP', 'Poznámka VIP', 'Stůl', 'Místo', 'Odbaven'];
  const lines = rows.map((g) => [
    g.guest_name,
    g.guest_email,
    g.group_name,
    g.is_vip ? 'ano' : '',
    g.vip_note,
    g.table_number != null ? `${g.table_number}${g.table_label ? ` (${g.table_label})` : ''}` : '',
    g.seat_number ?? '',
    g.checked_in_at ? new Date(g.checked_in_at).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' }) : '',
  ].map(csvCell).join(';'));
  return `﻿${[head.join(';'), ...lines].join('\r\n')}\r\n`;
}
