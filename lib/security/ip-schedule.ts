/**
 * Časový rozvrh IP whitelistu. Vše se vyhodnocuje v Europe/Prague.
 * Čisté funkce bez Node API – použitelné v proxy.ts, route handlerech i v prohlížeči.
 */

export const IP_SCHEDULE_TZ = 'Europe/Prague';
export const IP_SCHEDULE_MODES = ['always', 'once', 'recurring'] as const;

export type IpScheduleMode = (typeof IP_SCHEDULE_MODES)[number];
export type IpSchedule =
  | { mode: 'always' }
  /** startAt / endAt: pražský místní čas "YYYY-MM-DDTHH:MM". */
  | { mode: 'once'; startAt: string; endAt: string }
  /** daysOfWeek: 1 = Po … 7 = Ne (den, kdy okno začíná). endTime <= startTime = přes půlnoc. */
  | { mode: 'recurring'; daysOfWeek: number[]; startTime: string; endTime: string };

export type IpScheduleErrorCode = 'SCHEDULE_MODE' | 'ONCE_REQUIRED' | 'ONCE_ORDER' | 'DAYS_REQUIRED' | 'TIME_INVALID' | 'TIME_EQUAL';

const LOCAL_DT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_MS = 86_400_000;

const pragueFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: IP_SCHEDULE_TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function pragueParts(date: Date) {
  const p: Record<string, number> = {};
  for (const part of pragueFormat.formatToParts(date)) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute };
}

function pragueOffsetMs(utcMs: number) {
  const p = pragueParts(new Date(utcMs));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(utcMs / 60_000) * 60_000;
}

/** Pražský místní čas → okamžik. Neexistující čas (jarní posun) padne za mezeru, dvojitý vezme dřívější. */
function pragueToDate(year: number, month: number, day: number, hour: number, minute: number): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const before = wall - pragueOffsetMs(wall - DAY_MS);
  const after = wall - pragueOffsetMs(wall + DAY_MS);
  const valid = [before, after].filter((t) => t + pragueOffsetMs(t) === wall);
  return new Date(valid.length ? Math.min(...valid) : before);
}

export function parsePragueDateTime(value: unknown): Date | null {
  const m = String(value ?? '').match(LOCAL_DT);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const check = new Date(Date.UTC(y, mo - 1, d, h, mi));
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) return null;
  return pragueToDate(y, mo, d, h, mi);
}

export function validateIpSchedule(raw: unknown): { ok: true; schedule: IpSchedule } | { ok: false; code: IpScheduleErrorCode } {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (s.mode === 'always') return { ok: true, schedule: { mode: 'always' } };
  if (s.mode === 'once') {
    const start = parsePragueDateTime(s.startAt);
    const end = parsePragueDateTime(s.endAt);
    if (!start || !end) return { ok: false, code: 'ONCE_REQUIRED' };
    if (end.getTime() <= start.getTime()) return { ok: false, code: 'ONCE_ORDER' };
    return { ok: true, schedule: { mode: 'once', startAt: String(s.startAt).slice(0, 16), endAt: String(s.endAt).slice(0, 16) } };
  }
  if (s.mode === 'recurring') {
    const days = [...new Set((Array.isArray(s.daysOfWeek) ? s.daysOfWeek : []).map(Number))]
      .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
      .sort((a, b) => a - b);
    if (!days.length) return { ok: false, code: 'DAYS_REQUIRED' };
    const startTime = String(s.startTime ?? '');
    const endTime = String(s.endTime ?? '');
    if (!HHMM.test(startTime) || !HHMM.test(endTime)) return { ok: false, code: 'TIME_INVALID' };
    if (startTime === endTime) return { ok: false, code: 'TIME_EQUAL' };
    return { ok: true, schedule: { mode: 'recurring', daysOfWeek: days, startTime, endTime } };
  }
  return { ok: false, code: 'SCHEDULE_MODE' };
}

/** Uložená hodnota → rozvrh. Chybějící nebo poškozená = 'always' (raději blokovat než otevřít). */
export function normalizeIpSchedule(raw: unknown): IpSchedule {
  const res = validateIpSchedule(raw);
  return res.ok ? res.schedule : { mode: 'always' };
}

/** Okna opakovaného rozvrhu od včerejška na týden dopředu (pražské kalendářní dny). */
function recurringWindows(s: Extract<IpSchedule, { mode: 'recurring' }>, now: Date) {
  const today = pragueParts(now);
  const [sh, sm] = s.startTime.split(':').map(Number);
  const [eh, em] = s.endTime.split(':').map(Number);
  const overnight = s.endTime <= s.startTime;
  const out: Array<{ start: Date; end: Date }> = [];
  for (let offset = -1; offset <= 8; offset += 1) {
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + offset));
    if (!s.daysOfWeek.includes(d.getUTCDay() || 7)) continue;
    const e = new Date(d.getTime() + (overnight ? DAY_MS : 0));
    out.push({
      start: pragueToDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), sh, sm),
      end: pragueToDate(e.getUTCFullYear(), e.getUTCMonth() + 1, e.getUTCDate(), eh, em),
    });
  }
  return out;
}

export type IpWindowState = { active: boolean; endsAt: Date | null; remainingMs: number | null };

export function evaluateIpWhitelistWindow(schedule: IpSchedule, now: Date = new Date()): IpWindowState {
  const inactive: IpWindowState = { active: false, endsAt: null, remainingMs: null };
  const t = now.getTime();
  const until = (end: Date): IpWindowState => ({ active: true, endsAt: end, remainingMs: end.getTime() - t });
  if (schedule.mode === 'once') {
    const start = parsePragueDateTime(schedule.startAt);
    const end = parsePragueDateTime(schedule.endAt);
    return start && end && t >= start.getTime() && t < end.getTime() ? until(end) : inactive;
  }
  if (schedule.mode === 'recurring') {
    const hit = recurringWindows(schedule, now).find((w) => t >= w.start.getTime() && t < w.end.getTime());
    return hit ? until(hit.end) : inactive;
  }
  return { active: true, endsAt: null, remainingMs: null };
}

/** Nejbližší budoucí začátek okna (pro náhled v adminu). */
export function nextIpWhitelistStart(schedule: IpSchedule, now: Date = new Date()): Date | null {
  if (schedule.mode === 'once') {
    const start = parsePragueDateTime(schedule.startAt);
    return start && start.getTime() > now.getTime() ? start : null;
  }
  if (schedule.mode === 'recurring') return recurringWindows(schedule, now).find((w) => w.start.getTime() > now.getTime())?.start || null;
  return null;
}

/** Rozklad okamžiku vůči „teď“ pro texty typu „dnes v 18:00“. */
export function describePragueMoment(date: Date, now: Date, lang: 'cs' | 'en') {
  const a = pragueParts(date);
  const b = pragueParts(now);
  const diff = Math.round((Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day)) / DAY_MS);
  return {
    day: diff === 0 ? ('today' as const) : diff === 1 ? ('tomorrow' as const) : ('date' as const),
    time: `${String(a.hour).padStart(2, '0')}:${String(a.minute).padStart(2, '0')}`,
    date: new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: IP_SCHEDULE_TZ, day: 'numeric', month: lang === 'en' ? 'short' : 'numeric', year: 'numeric' }).format(date),
  };
}
