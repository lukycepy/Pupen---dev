import { getServerSupabase } from '@/lib/supabase-server';
import type { ReportRange } from '@/lib/reports/annual-report';

/** Statistiky docházky: registrace vs. skutečné odbavení u vstupu (rsvp + rsvp_checkins). */
export type AttendanceEventRow = {
  id: string;
  title: string;
  date: string;
  category: string | null;
  capacity: number | null;
  registered: number;
  checkedIn: number;
  waitlist: number;
  cancelled: number;
  noShowRate: number | null;
  fillRate: number | null;
};
export type AttendanceStats = {
  range: { from: string; to: string };
  events: AttendanceEventRow[];
  totals: { events: number; registered: number; checkedIn: number; waitlist: number; cancelled: number; noShowRate: number | null; avgCheckedIn: number | null };
  byCategory: { category: string; events: number; registered: number; checkedIn: number; noShowRate: number | null }[];
  byWeekday: { weekday: number; events: number; checkedIn: number }[];
};

const ACTIVE_EXCLUDED = new Set(['cancelled', 'expired', 'waitlist', 'rejected', 'refunded']);
const rate = (missing: number, total: number) => (total > 0 ? Math.round((missing / total) * 1000) / 10 : null);
const headcount = (attendees: unknown) => (Array.isArray(attendees) && attendees.length > 0 ? attendees.length : 1);

function chunk<T>(arr: T[], size = 200): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export async function computeAttendanceStats(range: ReportRange): Promise<AttendanceStats> {
  const sb = getServerSupabase();
  const fromIso = `${range.from}T00:00:00.000Z`;
  const toEnd = new Date(`${range.to}T00:00:00.000Z`);
  toEnd.setUTCDate(toEnd.getUTCDate() + 1);
  // Jen akce, které už začaly – u budoucích nemá smysl počítat neúčast.
  const toIso = new Date(Math.min(toEnd.getTime(), Date.now())).toISOString();

  const evRes = await sb.from('events').select('id, title, date, category, capacity').gte('date', fromIso).lt('date', toIso).order('date', { ascending: false }).limit(2000);
  if (evRes.error) throw evRes.error;
  const events = (evRes.data || []) as { id: string; title: string; date: string; category: string | null; capacity: number | null }[];

  const rsvps: { id: string; event_id: string; status: string | null; attendees: unknown; checked_in: boolean | null; checked_in_at: string | null }[] = [];
  const checkins: { event_id: string; rsvp_id: string | null }[] = [];
  for (const ids of chunk(events.map((e) => e.id))) {
    const [r, c] = await Promise.all([
      sb.from('rsvp').select('id, event_id, status, attendees, checked_in, checked_in_at').in('event_id', ids).limit(50000),
      sb.from('rsvp_checkins').select('event_id, rsvp_id').in('event_id', ids).limit(50000),
    ]);
    if (r.error) throw r.error;
    if (c.error) throw c.error;
    rsvps.push(...((r.data || []) as typeof rsvps));
    checkins.push(...((c.data || []) as typeof checkins));
  }
  const checkedRsvp = new Set(checkins.map((c) => c.rsvp_id).filter(Boolean) as string[]);

  const per = new Map<string, AttendanceEventRow>();
  for (const e of events) {
    per.set(e.id, { id: e.id, title: e.title, date: String(e.date), category: e.category, capacity: e.capacity ?? null, registered: 0, checkedIn: 0, waitlist: 0, cancelled: 0, noShowRate: null, fillRate: null });
  }
  for (const r of rsvps) {
    const row = per.get(r.event_id);
    if (!row) continue;
    const st = String(r.status || '').toLowerCase();
    if (st === 'waitlist') row.waitlist += 1;
    if (st === 'cancelled') row.cancelled += 1;
    if (ACTIVE_EXCLUDED.has(st)) continue;
    const n = headcount(r.attendees);
    row.registered += n;
    if (r.checked_in || r.checked_in_at || checkedRsvp.has(r.id)) row.checkedIn += n;
  }
  const rows = [...per.values()].map((r) => ({
    ...r,
    noShowRate: rate(Math.max(0, r.registered - r.checkedIn), r.registered),
    fillRate: r.capacity && r.capacity > 0 ? Math.round((r.registered / r.capacity) * 1000) / 10 : null,
  }));

  // Akce bez jediného odbavení nejspíš nepoužívaly skener – do míry neúčasti je nezapočítáváme.
  const scanned = rows.filter((r) => r.checkedIn > 0);
  const reg = scanned.reduce((a, r) => a + r.registered, 0);
  const chk = scanned.reduce((a, r) => a + r.checkedIn, 0);

  const cat = new Map<string, { events: number; registered: number; checkedIn: number; scannedReg: number; scannedChk: number }>();
  const wd = new Map<number, { events: number; checkedIn: number }>();
  for (const r of rows) {
    const key = r.category || '—';
    const c = cat.get(key) || { events: 0, registered: 0, checkedIn: 0, scannedReg: 0, scannedChk: 0 };
    c.events += 1;
    c.registered += r.registered;
    c.checkedIn += r.checkedIn;
    if (r.checkedIn > 0) {
      c.scannedReg += r.registered;
      c.scannedChk += r.checkedIn;
    }
    cat.set(key, c);
    const day = new Date(r.date).getUTCDay();
    const w = wd.get(day) || { events: 0, checkedIn: 0 };
    w.events += 1;
    w.checkedIn += r.checkedIn;
    wd.set(day, w);
  }

  return {
    range: { from: range.from, to: range.to },
    events: rows,
    totals: {
      events: rows.length,
      registered: rows.reduce((a, r) => a + r.registered, 0),
      checkedIn: rows.reduce((a, r) => a + r.checkedIn, 0),
      waitlist: rows.reduce((a, r) => a + r.waitlist, 0),
      cancelled: rows.reduce((a, r) => a + r.cancelled, 0),
      noShowRate: rate(Math.max(0, reg - chk), reg),
      avgCheckedIn: scanned.length ? Math.round((chk / scanned.length) * 10) / 10 : null,
    },
    byCategory: [...cat.entries()]
      .map(([category, c]) => ({ category, events: c.events, registered: c.registered, checkedIn: c.checkedIn, noShowRate: rate(Math.max(0, c.scannedReg - c.scannedChk), c.scannedReg) }))
      .sort((a, b) => b.checkedIn - a.checkedIn),
    byWeekday: [...wd.entries()].map(([weekday, w]) => ({ weekday, ...w })).sort((a, b) => a.weekday - b.weekday),
  };
}
