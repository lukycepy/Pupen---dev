import { median, similarity, stems } from '@/lib/ai';
import { addDays, todayPrague } from '@/lib/calendar';
import { getServerSupabase } from '@/lib/supabase-server';

/** Přehledy počítané přímo z dat bez modelu (AI-018, 024, 025, 034, 036, 045). */

const db = () => getServerSupabase();
const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date(iso));
const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const avg = (list: number[]) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : 0);

export async function eventHistory() {
  const events = (await db().from('events').select('id, title_cs, event_type, starts_at').is('deleted_at', null).lt('starts_at', new Date().toISOString()).neq('status', 'draft').neq('status', 'cancelled').order('starts_at', { ascending: false }).limit(100)).data ?? [];
  const regs = events.length ? ((await db().from('event_registrations').select('event_id, seats, checked_in_at').eq('status', 'confirmed').in('event_id', events.map((e) => e.id)).limit(20000)).data ?? []) : [];
  return events.map((e) => {
    const mine = regs.filter((r) => r.event_id === e.id);
    const confirmed = mine.reduce((s, r) => s + (r.seats ?? 1), 0);
    const attended = mine.filter((r) => r.checked_in_at).reduce((s, r) => s + (r.seats ?? 1), 0);
    return { id: e.id, title: e.title_cs, type: e.event_type as string, day: day(e.starts_at), confirmed, attended };
  });
}

export const historyText = (rows: Awaited<ReturnType<typeof eventHistory>>) =>
  rows.map((r) => `${r.day}; ${r.title}; typ ${r.type}; přihlášeno ${r.confirmed}; dorazilo ${r.attended}; nedorazilo ${Math.max(0, r.confirmed - r.attended)}`).join('\n') || 'Zatím nejsou žádné proběhlé akce.';

export async function calendarInsights() {
  const today = todayPrague();
  const until = addDays(today, 90);
  const [entries, events, history] = await Promise.all([
    db().from('calendar_entries').select('title_cs, all_day, start_date, starts_at, category').or(`and(start_date.gte.${today},start_date.lte.${until}),and(starts_at.gte."${today}T00:00:00Z",starts_at.lte."${until}T23:59:59Z")`).limit(1000),
    db().from('events').select('title_cs, starts_at, event_type').is('deleted_at', null).neq('status', 'cancelled').gte('starts_at', `${today}T00:00:00Z`).lte('starts_at', `${until}T23:59:59Z`).limit(300),
    eventHistory(),
  ]);
  const all = [
    ...(entries.data ?? []).map((e) => ({ title: e.title_cs as string, day: e.all_day ? (e.start_date as string) : day(e.starts_at), source: 'calendar' })),
    ...(events.data ?? []).map((e) => ({ title: e.title_cs as string, day: day(e.starts_at), source: 'event' })),
  ];
  const duplicates = all.flatMap((a, i) => all.slice(i + 1).filter((b) => a.day === b.day && similarity(a.title, b.title) >= 0.45).map((b) => ({ day: a.day, a: a.title, b: b.title }))).slice(0, 20);
  // Volné dny pro akci: pondělí–čtvrtek, čím méně kolizí, tím lépe.
  const dates = Array.from({ length: 45 }, (_, i) => addDays(today, i + 7))
    .filter((d) => weekday(d) >= 1 && weekday(d) <= 4)
    .map((d) => ({ day: d, conflicts: all.filter((x) => x.day === d).length }))
    .sort((a, b) => a.conflicts - b.conflicts || a.day.localeCompare(b.day))
    .slice(0, 5);
  const predictions = (events.data ?? []).map((e) => {
    const d = day(e.starts_at);
    const same = history.filter((h) => h.type === e.event_type && h.confirmed > 0);
    const sameDay = same.filter((h) => weekday(h.day) === weekday(d));
    const basis = sameDay.length >= 3 ? sameDay : same;
    return { title: e.title_cs as string, day: d, expected: avg(basis.map((h) => h.attended || h.confirmed)), basis: basis.length };
  }).filter((p) => p.basis > 0);
  return { duplicates, dates, predictions };
}

export async function financeInsights() {
  const since = addDays(todayPrague(), -365);
  const [tx, budgets, events] = await Promise.all([
    db().from('fin_transactions').select('booked_on, amount, category, counterparty, event_id, storno_of, id').gte('booked_on', since).limit(10000),
    db().from('fin_budgets').select('event_id, planned').not('event_id', 'is', null).limit(2000),
    db().from('events').select('id, title_cs, event_type').is('deleted_at', null).limit(1000),
  ]);
  const reversed = new Set((tx.data ?? []).flatMap((t) => (t.storno_of ? [t.storno_of, t.id] : [])));
  const out = (tx.data ?? []).filter((t) => Number(t.amount) < 0 && !reversed.has(t.id)).map((t) => ({ ...t, value: -Number(t.amount) }));
  const anomalies: { day: string; kind: 'large' | 'duplicate' | 'budget'; text: string }[] = [];
  for (const t of out) {
    const same = out.filter((x) => x.category === t.category);
    if (same.length >= 5 && t.value > 3 * median(same.map((x) => x.value))) anomalies.push({ day: t.booked_on, kind: 'large', text: `${t.category}: ${t.value} Kč (${t.counterparty})` });
    const twin = out.find((x) => x.id < t.id && x.value === t.value && x.counterparty && x.counterparty === t.counterparty && Math.abs(Date.parse(x.booked_on) - Date.parse(t.booked_on)) <= 7 * 86_400_000);
    if (twin) anomalies.push({ day: t.booked_on, kind: 'duplicate', text: `${t.counterparty}: 2× ${t.value} Kč` });
  }
  const spent = new Map<string, number>();
  for (const t of out) if (t.event_id) spent.set(t.event_id, (spent.get(t.event_id) ?? 0) + t.value);
  const byType = new Map<string, number[]>();
  for (const e of events.data ?? []) {
    const planned = (budgets.data ?? []).filter((b) => b.event_id === e.id).reduce((s, b) => s + Number(b.planned), 0);
    const real = spent.get(e.id);
    if (!real) continue;
    if (planned > 0 && real > planned) anomalies.push({ day: '', kind: 'budget', text: `${e.title_cs}: ${real} Kč / ${planned} Kč` });
    byType.set(e.event_type, [...(byType.get(e.event_type) ?? []), real]);
  }
  return { anomalies: anomalies.slice(0, 30), budgets: [...byType].map(([type, values]) => ({ type, median: Math.round(median(values)), count: values.length })) };
}

/** Kdo se hodí na neobsazené směny podle dovedností v profilu (AI-045). */
export async function volunteerMatches() {
  const shifts = (await db().from('event_organizer_shifts').select('id, role, starts_at, event:events(title_cs, starts_at)').is('user_id', null).eq('person_name', '').limit(100)).data ?? [];
  const upcoming = shifts.filter((s) => new Date((s.starts_at ?? (s.event as unknown as { starts_at: string }).starts_at) as string).getTime() > Date.now());
  if (!upcoming.length) return [];
  const people = (await db().from('profiles').select('full_name, skills').eq('is_member', true).eq('is_active', true).limit(1000)).data ?? [];
  return upcoming
    .map((s) => {
      const words = new Set(stems(s.role));
      const fit = people.filter((p) => ((p.skills as string[]) ?? []).some((k) => stems(k).some((w) => words.has(w)))).map((p) => p.full_name as string).slice(0, 5);
      return { event: (s.event as unknown as { title_cs: string }).title_cs, role: s.role as string, people: fit };
    })
    .filter((m) => m.people.length);
}
