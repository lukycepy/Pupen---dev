/** Analytika bez cookies: sdílené typy a výpočty (bez 'use client'). */
export const TRACK_KINDS = ['view', 'register_click', 'cta_view_a', 'cta_view_b', 'cta_click_a', 'cta_click_b', 'lcp', 'cls', 'inp'] as const;
export type TrackKind = (typeof TRACK_KINDS)[number];

/** Cesty s osobním obsahem nebo tajným tokenem se neměří vůbec. */
const PRIVATE = /^\/(cs|en)\/(admin|clen|vstupenka|overeni|schranka-duvery|zdravi-spolku|obnova-hesla|eshop\/(objednavka|poukaz)|newsletter\/(potvrdit|odhlasit)|hlasovani)(\/|$)/;

export function trackablePath(path: string): string | null {
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (PRIVATE.test(clean) || /[a-f0-9]{24,}/i.test(clean) || clean.length > 200) return null;
  return /^\/(cs|en)(\/[a-z0-9-]+)*$/.test(clean) ? clean : null;
}

/** Zdroj návštěvy: jen krátké štítky z UTM, nic volného. */
export const utmLabel = (value: string | null | undefined) => (value ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 60);

type Attendance = { email: string; event_id: string; starts_at: string };

/** Kolik lidí přišlo na 1., 2. a 3. akci (DEV-025). */
export function retention(rows: Attendance[]): [number, number, number] {
  const events = new Map<string, Set<string>>();
  for (const r of rows) events.set(r.email, (events.get(r.email) ?? new Set()).add(r.event_id));
  const sizes = [...events.values()].map((s) => s.size);
  return [sizes.length, sizes.filter((n) => n >= 2).length, sizes.filter((n) => n >= 3).length];
}

/** Průměrná účast podle dne v týdnu (0 = pondělí) a hodiny začátku v Praze (DEV-026). */
export function bestSlots(events: { starts_at: string; attended: number }[]): { day: number; hour: number; average: number; events: number }[] {
  const out = new Map<string, { day: number; hour: number; sum: number; events: number }>();
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', weekday: 'short', hour: '2-digit', hourCycle: 'h23' });
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  for (const e of events) {
    const parts = Object.fromEntries(fmt.formatToParts(new Date(e.starts_at)).map((p) => [p.type, p.value]));
    const day = days.indexOf(parts.weekday);
    const hour = Number(parts.hour);
    const row = out.get(`${day}-${hour}`) ?? { day, hour, sum: 0, events: 0 };
    row.sum += e.attended;
    row.events++;
    out.set(`${day}-${hour}`, row);
  }
  return [...out.values()].map((r) => ({ day: r.day, hour: r.hour, events: r.events, average: Math.round(r.sum / r.events) })).sort((a, b) => b.average - a.average);
}

/** Skupiny menší než `min` se sloučí do „ostatní“, aby nešlo nikoho poznat (DEV-027). */
export function anonymizedGroups(values: (string | number | null)[], min = 5): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const v of values) if (v !== null && v !== '') counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
  const big = [...counts].filter(([, n]) => n >= min).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
  const rest = [...counts].filter(([, n]) => n < min).reduce((s, [, n]) => s + n, 0);
  return rest >= min ? [...big, { label: '*', count: rest }] : big;
}
