import { getServerSupabase } from '@/lib/supabase-server';
import { BrandDocument, documentCode } from '@/lib/pdf/brandLayout';
import { buildCsv } from '@/lib/csv';

/**
 * Spolková analytika a Výroční zpráva / Přehled období.
 * Vše se počítá z vlastních tabulek (žádný externí tracking). Chybějící tabulka = prázdná sekce.
 */

export type ReportPeriodKind = 'semester' | 'academic' | 'calendar' | 'custom';
export type ReportRange = { from: string; to: string; kind: ReportPeriodKind; label: string };

export type ReportMonth = { month: string; events: number; attendance: number; newMembers: number; hours: number };
export type ReportEvent = { id: string; title: string; date: string; attendance: number; checkedIn: number; income: number; expenses: number; balance: number };
export type ReportLink = { title: string; clicks: number; source: 'ig' | 'short' };
export type ReportAsset = { name: string; loans: number; qty: number };

export type AnnualReportData = {
  range: ReportRange;
  generatedAt: string;
  kpi: {
    events: number;
    attendance: number;
    checkedIn: number;
    activeMembers: number;
    newMembers: number;
    volunteerHours: number;
    shifts: number;
    shiftAssignments: number;
    loans: number;
    loanedUnits: number;
    igClicks: number;
    eventIncome: number;
    eventExpenses: number;
    eventBalance: number;
    shopRevenue: number;
    shopOrders: number;
  };
  months: ReportMonth[];
  events: ReportEvent[];
  links: ReportLink[];
  assets: ReportAsset[];
};

const INACTIVE_RSVP = new Set(['cancelled', 'expired', 'waitlist', 'rejected', 'refunded']);
const PAID_MERCH = new Set(['paid', 'ready_for_pickup', 'picked_up']);

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Výchozí rozsahy období (akademický rok začíná 1. 9., zimní semestr září–leden, letní únor–srpen). */
export function resolveReportRange(kind: string | null, fromRaw?: string | null, toRaw?: string | null, now = new Date()): ReportRange {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  if (kind === 'custom' && isDate(fromRaw) && isDate(toRaw) && fromRaw <= toRaw) {
    return { kind: 'custom', from: fromRaw, to: toRaw, label: `${fromRaw} – ${toRaw}` };
  }
  if (kind === 'calendar') return { kind: 'calendar', from: `${y}-01-01`, to: `${y}-12-31`, label: `${y}` };
  if (kind === 'academic') {
    const start = m >= 9 ? y : y - 1;
    return { kind: 'academic', from: `${start}-09-01`, to: `${start + 1}-08-31`, label: `${start}/${String(start + 1).slice(2)}` };
  }
  // aktuální semestr
  if (m >= 9 || m === 1) {
    const start = m >= 9 ? y : y - 1;
    return { kind: 'semester', from: `${start}-09-01`, to: `${start + 1}-01-31`, label: `ZS ${start}/${String(start + 1).slice(2)}` };
  }
  return { kind: 'semester', from: `${y}-02-01`, to: `${y}-08-31`, label: `LS ${y - 1}/${String(y).slice(2)}` };
}

async function safeRows<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  try {
    const r = await p;
    if (r.error) return [];
    return (Array.isArray(r.data) ? r.data : []) as T[];
  } catch {
    return [];
  }
}

function monthKeys(from: string, to: string) {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endY = Number(to.slice(0, 4));
  const endM = Number(to.slice(5, 7));
  while ((y < endY || (y === endY && m <= endM)) && out.length < 60) {
    out.push(`${y}-${pad(m)}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export async function computeAnnualReport(range: ReportRange): Promise<AnnualReportData> {
  const sb = getServerSupabase();
  const fromIso = `${range.from}T00:00:00.000Z`;
  const toEnd = new Date(`${range.to}T00:00:00.000Z`);
  toEnd.setUTCDate(toEnd.getUTCDate() + 1);
  const toIso = toEnd.toISOString();

  const [events, profiles, shifts, loans, items, igLinks, shortStats, shortLinks, merch] = await Promise.all([
    safeRows<{ id: string; title: string; date: string }>(sb.from('events').select('id, title, date').gte('date', fromIso).lt('date', toIso).order('date').limit(2000)),
    safeRows<{ id: string; is_member: boolean | null; member_since: string | null; member_expires_at: string | null; created_at: string | null }>(
      sb.from('profiles').select('id, is_member, member_since, member_expires_at, created_at').limit(20000),
    ),
    safeRows<{ id: string; starts_at: string; ends_at: string }>(sb.from('event_shifts').select('id, starts_at, ends_at').gte('starts_at', fromIso).lt('starts_at', toIso).limit(5000)),
    safeRows<{ id: string; item_id: string; qty: number; date_from: string; status: string }>(
      sb.from('inventory_loans').select('id, item_id, qty, date_from, status').gte('date_from', range.from).lte('date_from', range.to).limit(5000),
    ),
    safeRows<{ id: string; name: string }>(sb.from('inventory_items').select('id, name').limit(5000)),
    safeRows<{ title_cs: string; clicks_count: number }>(sb.from('ig_links').select('title_cs, clicks_count').order('clicks_count', { ascending: false }).limit(10)),
    safeRows<{ link_id: string; clicks: number }>(sb.from('short_link_daily_stats').select('link_id, clicks').gte('day', range.from).lte('day', range.to).limit(20000)),
    safeRows<{ id: string; slug: string; title: string | null }>(sb.from('short_links').select('id, slug, title').limit(2000)),
    safeRows<{ id: string; status: string; total_czk: number | null; paid_amount: number | null; paid_at: string | null; created_at: string }>(
      sb.from('merch_orders').select('id, status, total_czk, paid_amount, paid_at, created_at').gte('created_at', fromIso).lt('created_at', toIso).limit(10000),
    ),
  ]);

  const eventIds = events.map((e) => e.id);
  const chunk = <T,>(arr: T[], n = 200) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
  const rsvps: Array<{ event_id: string; status: string | null; attendees: unknown; checked_in: boolean | null; checked_in_at: string | null }> = [];
  const orders: Array<{ event_id: string; status: string | null; paid_amount: number | null; total_amount: number | null }> = [];
  const expenses: Array<{ event_id: string; amount_czk: number | null }> = [];
  for (const ids of chunk(eventIds)) {
    const [r, o, x] = await Promise.all([
      safeRows<(typeof rsvps)[number]>(sb.from('rsvp').select('event_id, status, attendees, checked_in, checked_in_at').in('event_id', ids).limit(50000)),
      safeRows<(typeof orders)[number]>(sb.from('event_orders').select('event_id, status, paid_amount, total_amount').in('event_id', ids).limit(50000)),
      safeRows<(typeof expenses)[number]>(sb.from('event_expenses').select('event_id, amount_czk').in('event_id', ids).limit(50000)),
    ]);
    rsvps.push(...r);
    orders.push(...o);
    expenses.push(...x);
  }

  const shiftIds = shifts.map((s) => s.id);
  const assignments: Array<{ shift_id: string; status: string | null }> = [];
  for (const ids of chunk(shiftIds)) {
    assignments.push(...(await safeRows<(typeof assignments)[number]>(sb.from('event_shift_assignments').select('shift_id, status').in('shift_id', ids).limit(50000))));
  }

  // --- akce, účast, ekonomika
  const perEvent = new Map<string, ReportEvent>();
  for (const e of events) perEvent.set(e.id, { id: e.id, title: e.title, date: String(e.date).slice(0, 10), attendance: 0, checkedIn: 0, income: 0, expenses: 0, balance: 0 });
  for (const r of rsvps) {
    const ev = perEvent.get(r.event_id);
    if (!ev || INACTIVE_RSVP.has(String(r.status || '').toLowerCase())) continue;
    ev.attendance += Array.isArray(r.attendees) && r.attendees.length > 0 ? r.attendees.length : 1;
    if (r.checked_in || r.checked_in_at) ev.checkedIn += 1;
  }
  for (const o of orders) {
    const ev = perEvent.get(o.event_id);
    if (!ev || String(o.status) !== 'paid') continue;
    ev.income += num(o.paid_amount) || num(o.total_amount);
  }
  for (const x of expenses) {
    const ev = perEvent.get(x.event_id);
    if (ev) ev.expenses += num(x.amount_czk);
  }
  for (const ev of perEvent.values()) ev.balance = ev.income - ev.expenses;
  const eventList = [...perEvent.values()];

  // --- členové
  const inRange = (iso: string | null) => !!iso && iso >= fromIso && iso < toIso;
  const members = profiles.filter((p) => p.is_member);
  const activeMembers = members.filter((p) => (!p.member_expires_at || p.member_expires_at >= fromIso) && (!p.member_since || p.member_since < toIso)).length;
  const newMemberRows = members.filter((p) => inRange(p.member_since));

  // --- dobrovolnictví
  const shiftHours = new Map(shifts.map((s) => [s.id, Math.max(0, (new Date(s.ends_at).getTime() - new Date(s.starts_at).getTime()) / 3_600_000)]));
  const shiftStart = new Map(shifts.map((s) => [s.id, s.starts_at]));
  const activeAssignments = assignments.filter((a) => !['cancelled', 'declined', 'rejected', 'swapped_out'].includes(String(a.status || '')));
  const volunteerHours = activeAssignments.reduce((sum, a) => sum + (shiftHours.get(a.shift_id) || 0), 0);

  // --- půjčovna
  const itemName = new Map(items.map((i) => [i.id, i.name]));
  const realLoans = loans.filter((l) => l.status !== 'rejected');
  const perAsset = new Map<string, ReportAsset>();
  for (const l of realLoans) {
    const name = itemName.get(l.item_id) || '—';
    const a = perAsset.get(name) || { name, loans: 0, qty: 0 };
    a.loans += 1;
    a.qty += num(l.qty);
    perAsset.set(name, a);
  }

  // --- odkazy
  const links: ReportLink[] = igLinks.filter((l) => num(l.clicks_count) > 0).map((l) => ({ title: l.title_cs, clicks: num(l.clicks_count), source: 'ig' as const }));
  const shortTitle = new Map(shortLinks.map((s) => [s.id, s.title || `/${s.slug}`]));
  const shortClicks = new Map<string, number>();
  for (const s of shortStats) shortClicks.set(s.link_id, (shortClicks.get(s.link_id) || 0) + num(s.clicks));
  for (const [id, clicks] of shortClicks) if (clicks > 0) links.push({ title: shortTitle.get(id) || id, clicks, source: 'short' });
  links.sort((a, b) => b.clicks - a.clicks);

  // --- e-shop
  const paidMerch = merch.filter((o) => PAID_MERCH.has(String(o.status)));
  const shopRevenue = paidMerch.reduce((s, o) => s + (num(o.paid_amount) || num(o.total_czk)), 0);

  // --- trend po měsících
  const months = new Map(monthKeys(range.from, range.to).map((k) => [k, { month: k, events: 0, attendance: 0, newMembers: 0, hours: 0 } as ReportMonth]));
  for (const ev of eventList) {
    const m = months.get(ev.date.slice(0, 7));
    if (m) {
      m.events += 1;
      m.attendance += ev.attendance;
    }
  }
  for (const p of newMemberRows) {
    const m = months.get(String(p.member_since).slice(0, 7));
    if (m) m.newMembers += 1;
  }
  for (const a of activeAssignments) {
    const m = months.get(String(shiftStart.get(a.shift_id) || '').slice(0, 7));
    if (m) m.hours += shiftHours.get(a.shift_id) || 0;
  }

  const eventIncome = eventList.reduce((s, e) => s + e.income, 0);
  const eventExpenses = eventList.reduce((s, e) => s + e.expenses, 0);

  return {
    range,
    generatedAt: new Date().toISOString(),
    kpi: {
      events: eventList.length,
      attendance: eventList.reduce((s, e) => s + e.attendance, 0),
      checkedIn: eventList.reduce((s, e) => s + e.checkedIn, 0),
      activeMembers,
      newMembers: newMemberRows.length,
      volunteerHours: Math.round(volunteerHours * 10) / 10,
      shifts: shifts.length,
      shiftAssignments: activeAssignments.length,
      loans: realLoans.length,
      loanedUnits: realLoans.reduce((s, l) => s + num(l.qty), 0),
      igClicks: links.filter((l) => l.source === 'ig').reduce((s, l) => s + l.clicks, 0),
      eventIncome,
      eventExpenses,
      eventBalance: eventIncome - eventExpenses,
      shopRevenue,
      shopOrders: paidMerch.length,
    },
    months: [...months.values()].map((m) => ({ ...m, hours: Math.round(m.hours * 10) / 10 })),
    events: eventList.sort((a, b) => b.attendance - a.attendance || a.date.localeCompare(b.date)),
    links: links.slice(0, 10),
    assets: [...perAsset.values()].sort((a, b) => b.loans - a.loans).slice(0, 15),
  };
}

// ------------------------------------------------------------------ Export

const czk = (n: number) => `${Math.round(n).toLocaleString('cs-CZ')} Kč`;
const fmtDay = (d: string) => {
  const [y, m, day] = d.split('-');
  return y && m && day ? `${Number(day)}. ${Number(m)}. ${y}` : d;
};

export function annualReportCsv(r: AnnualReportData): string {
  const rows: Array<Array<string | number>> = [];
  rows.push(['Sekce', 'Položka', 'Hodnota', 'Doplněk']);
  rows.push(['Období', r.range.label, `${r.range.from} – ${r.range.to}`, '']);
  const k = r.kpi;
  const kpis: Array<[string, number]> = [
    ['Akce', k.events],
    ['Celková účast', k.attendance],
    ['Odbavení (check-in)', k.checkedIn],
    ['Aktivní členové', k.activeMembers],
    ['Noví členové', k.newMembers],
    ['Dobrovolnické hodiny', k.volunteerHours],
    ['Směny', k.shifts],
    ['Obsazení směn', k.shiftAssignments],
    ['Výpůjčky majetku', k.loans],
    ['Zapůjčené kusy', k.loanedUnits],
    ['Kliky /ig', k.igClicks],
    ['Příjmy akcí (Kč)', k.eventIncome],
    ['Výdaje akcí (Kč)', k.eventExpenses],
    ['Bilance akcí (Kč)', k.eventBalance],
    ['Tržby e-shopu (Kč)', k.shopRevenue],
    ['Zaplacené objednávky e-shopu', k.shopOrders],
  ];
  for (const [label, value] of kpis) rows.push(['KPI', label, value, '']);
  for (const m of r.months) rows.push(['Měsíc', m.month, `akce ${m.events}; účast ${m.attendance}; noví členové ${m.newMembers}; hodiny ${m.hours}`, '']);
  for (const e of r.events) rows.push(['Akce', e.title, e.attendance, `${e.date}; příjmy ${e.income}; výdaje ${e.expenses}; bilance ${e.balance}`]);
  for (const l of r.links) rows.push(['Odkazy', l.title, l.clicks, l.source === 'ig' ? '/ig (celkem)' : 'krátký odkaz (období)']);
  for (const a of r.assets) rows.push(['Půjčovna', a.name, a.loans, `${a.qty} ks`]);
  return buildCsv(rows);
}

export async function annualReportPdf(r: AnnualReportData): Promise<Buffer> {
  const k = r.kpi;
  const isYear = r.range.kind === 'academic' || r.range.kind === 'calendar';
  const docTitle = isYear ? `Výroční zpráva ${r.range.label}` : `Přehled období ${r.range.label}`;
  const b = await BrandDocument.create({ title: docTitle, subject: 'Spolková analytika – souhrn činnosti' });
  const code = documentCode('VZ', `${r.range.from}:${r.range.to}:${r.generatedAt}`);

  b.title({
    eyebrow: isYear ? 'Výroční zpráva' : 'Přehled semestru',
    title: docTitle,
    subtitle: `Souhrn činnosti Studentského spolku Pupen za období ${fmtDay(r.range.from)} – ${fmtDay(r.range.to)}. Data pocházejí z interních systémů spolku.`,
  });
  b.metaBox([
    { label: 'Období', value: `${fmtDay(r.range.from)} – ${fmtDay(r.range.to)}` },
    { label: 'Vygenerováno', value: new Date(r.generatedAt).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' }) },
    { label: 'Kód dokumentu', value: code },
  ]);

  b.section('Klíčové ukazatele');
  b.cards([
    { label: 'Akce', value: String(k.events), hint: `účast ${k.attendance}`, tone: 'green' },
    { label: 'Aktivní členové', value: String(k.activeMembers), hint: `noví ${k.newMembers}`, tone: 'green' },
    { label: 'Dobrovolnictví', value: `${k.volunteerHours} h`, hint: `${k.shiftAssignments} obsazení · ${k.shifts} směn`, tone: 'wheat' },
  ]);
  b.cards([
    { label: 'Výpůjčky majetku', value: String(k.loans), hint: `${k.loanedUnits} kusů`, tone: 'neutral' },
    { label: 'Bilance akcí', value: czk(k.eventBalance), hint: `příjmy ${czk(k.eventIncome)}`, tone: k.eventBalance >= 0 ? 'green' : 'wheat' },
    { label: 'E-shop', value: czk(k.shopRevenue), hint: `${k.shopOrders} objednávek`, tone: 'neutral' },
  ]);

  b.section('Vývoj po měsících');
  b.table(
    [
      { header: 'Měsíc', width: 110, bold: true },
      { header: 'Akce', width: 80, align: 'right' },
      { header: 'Účast', width: 100, align: 'right' },
      { header: 'Noví členové', width: 100, align: 'right' },
      { header: 'Dobrovolnické hodiny', width: b.contentWidth - 390, align: 'right' },
    ],
    r.months.map((m) => [m.month, String(m.events), String(m.attendance), String(m.newMembers), String(m.hours)]),
    { emptyTitle: 'Bez dat za období' },
  );

  b.section('Klíčové akce', `${r.events.length} akcí`);
  b.table(
    [
      { header: 'Akce', width: b.contentWidth - 300, bold: true },
      { header: 'Datum', width: 75 },
      { header: 'Účast', width: 55, align: 'right' },
      { header: 'Příjmy', width: 85, align: 'right' },
      { header: 'Bilance', width: 85, align: 'right' },
    ],
    r.events.slice(0, 25).map((e) => [e.title, fmtDay(e.date), String(e.attendance), e.income ? czk(e.income) : '—', e.income || e.expenses ? czk(e.balance) : '—']),
    { emptyTitle: 'V období nebyly žádné akce' },
  );

  b.section('Dobrovolnictví');
  b.keyValues([
    { label: 'Vypsané směny', value: String(k.shifts) },
    { label: 'Obsazení směn', value: String(k.shiftAssignments) },
    { label: 'Odpracované hodiny', value: `${k.volunteerHours} h` },
    { label: 'Odbavení na akcích', value: String(k.checkedIn) },
  ]);

  b.section('Majetek a půjčovna', `${k.loans} výpůjček`);
  b.table(
    [
      { header: 'Položka', width: b.contentWidth - 160, bold: true },
      { header: 'Výpůjček', width: 80, align: 'right' },
      { header: 'Kusů', width: 80, align: 'right' },
    ],
    r.assets.map((a) => [a.name, String(a.loans), String(a.qty)]),
    { emptyTitle: 'Žádné výpůjčky v období' },
  );

  b.section('Ekonomika akcí a e-shopu');
  b.keyValues([
    { label: 'Příjmy akcí', value: czk(k.eventIncome) },
    { label: 'Výdaje akcí', value: czk(k.eventExpenses) },
    { label: 'Bilance akcí', value: czk(k.eventBalance) },
    { label: 'Tržby e-shopu', value: `${czk(k.shopRevenue)} (${k.shopOrders} objednávek)` },
  ]);

  if (r.links.length) {
    b.section('Nejklikanější odkazy');
    b.table(
      [
        { header: 'Odkaz', width: b.contentWidth - 180, bold: true },
        { header: 'Zdroj', width: 100 },
        { header: 'Kliky', width: 80, align: 'right' },
      ],
      r.links.map((l) => [l.title, l.source === 'ig' ? '/ig' : 'krátký odkaz', String(l.clicks)]),
    );
  }

  b.callout('Přehled je generován automaticky z dat spolku. Finanční údaje vycházejí z evidovaných plateb a výdajů akcí a e-shopu; nejde o účetní závěrku.', 'wheat');

  return Buffer.from(
    await b.save({ code, issuedAt: r.generatedAt, statement: 'Dokument byl vygenerován ze systému Pupen Control.' }),
  );
}
