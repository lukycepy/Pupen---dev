/**
 * Docházka na akcích (EVT-032) a evidence chronických no-show (EVT-033). Čisté funkce bez DB.
 * No-show = potvrzená registrace (confirmed / pending_payment zaplacená se nepočítá zvlášť), která na proběhlé
 * akci neprošla check-inem. Zrušené registrace a náhradníci se nepočítají.
 */
export type AttendanceRow = { event_id: string; email: string | null; full_name: string | null; status: string; checked_in_at: string | null };
export type AttendanceEvent = { id: string; title_cs: string; title_en: string; starts_at: string };

export type EventAttendance = { event: AttendanceEvent; registered: number; attended: number; rate: number };
export type NoShowPerson = { email: string; name: string; noShows: number; attended: number; events: string[] };

export const NO_SHOW_MIN_DEFAULT = 3;

export function isCountedRegistration(status: string): boolean {
  return status === 'confirmed';
}

export function summarizeAttendance(events: AttendanceEvent[], rows: AttendanceRow[]): EventAttendance[] {
  return events
    .map((event) => {
      const mine = rows.filter((r) => r.event_id === event.id && isCountedRegistration(r.status));
      const attended = mine.filter((r) => r.checked_in_at).length;
      return { event, registered: mine.length, attended, rate: mine.length ? Math.round((attended / mine.length) * 100) : 0 };
    })
    .filter((s) => s.registered > 0)
    .sort((a, b) => Date.parse(b.event.starts_at) - Date.parse(a.event.starts_at));
}

/** Lidé s alespoň `min` neomluvenými neúčastmi (podle e-mailu, bez ohledu na velikost písmen), nejhorší první. */
export function findNoShows(events: AttendanceEvent[], rows: AttendanceRow[], min = NO_SHOW_MIN_DEFAULT): NoShowPerson[] {
  const titles = new Map(events.map((e) => [e.id, e.title_cs]));
  const people = new Map<string, NoShowPerson>();
  for (const r of rows) {
    if (!r.email || !isCountedRegistration(r.status) || !titles.has(r.event_id)) continue;
    const key = r.email.trim().toLowerCase();
    const p = people.get(key) ?? { email: key, name: r.full_name?.trim() || key, noShows: 0, attended: 0, events: [] };
    if (r.checked_in_at) p.attended += 1;
    else {
      p.noShows += 1;
      p.events.push(titles.get(r.event_id)!);
    }
    people.set(key, p);
  }
  return [...people.values()].filter((p) => p.noShows >= Math.max(1, min)).sort((a, b) => b.noShows - a.noShows || a.email.localeCompare(b.email));
}
