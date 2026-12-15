/**
 * Modul Kalendář: vytěžování termínů bez AI a bez externích služeb (CUST-005).
 *
 * - parseQuickText(): rychlé přidání přirozeným textem, např. „Schůze zítra 18:00 A341“ (CAL-042).
 * - extractDrafts(): řádky textu z PDF harmonogramu nebo vloženého textu → návrhy termínů (CAL-006, CAL-033, AUT-001).
 * - parseIcs(): import externího kalendáře .ics (CAL-012).
 *
 * Vše jsou čisté funkce. Výsledek je vždy jen návrh: před uložením ho správce zkontroluje (CAL-008).
 */

import {
  addDays,
  CALENDAR_ROOMS,
  foldText,
  isValidDay,
  isValidTime,
  matchRoom,
  pad,
  toPragueDayTime,
  weekdayIndex,
  type CalendarCategory,
  type CalendarDraft,
  type CalendarRoomKey,
  type CalendarScope,
} from '@/lib/calendar';

const MONTHS: Record<string, number> = {
  leden: 1, ledna: 1, january: 1, jan: 1,
  unor: 2, unora: 2, february: 2, feb: 2,
  brezen: 3, brezna: 3, march: 3, mar: 3,
  duben: 4, dubna: 4, april: 4, apr: 4,
  kveten: 5, kvetna: 5, may: 5,
  cerven: 6, cervna: 6, june: 6, jun: 6,
  cervenec: 7, cervence: 7, july: 7, jul: 7,
  srpen: 8, srpna: 8, august: 8, aug: 8,
  zari: 9, september: 9, sep: 9, sept: 9,
  rijen: 10, rijna: 10, october: 10, oct: 10,
  listopad: 11, listopadu: 11, november: 11, nov: 11,
  prosinec: 12, prosince: 12, december: 12, dec: 12,
};
const MONTH_RE = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');

const WEEKDAYS: Record<string, number> = {
  pondeli: 0, monday: 0, utery: 1, tuesday: 1, streda: 2, stredu: 2, wednesday: 2, ctvrtek: 3, thursday: 3,
  patek: 4, friday: 4, sobota: 5, sobotu: 5, saturday: 5, nedele: 6, nedeli: 6, sunday: 6,
};

type DatePart = { d: number; m: number; y: number | null };
type Span = { start: number; end: number };

// Datum: „12. 1. 2027“, „12.1.“, „12. ledna 2027“, „2027-01-12“. Pracuje nad textem bez diakritiky (foldText).
const DATE_SRC = `(?:(\\d{4})-(\\d{2})-(\\d{2})|(\\d{1,2})\\.\\s*(?:(\\d{1,2})\\.|(${MONTH_RE})\\b)\\s*(\\d{4})?)`;
const DASH = '\\s*(?:[-–—]|\\bdo\\b|\\buntil\\b|\\bto\\b)\\s*';

function readDate(m: RegExpExecArray, offset: number): DatePart | null {
  if (m[offset + 1]) return { y: Number(m[offset + 1]), m: Number(m[offset + 2]), d: Number(m[offset + 3]) };
  const d = Number(m[offset + 4]);
  const month = m[offset + 5] ? Number(m[offset + 5]) : MONTHS[m[offset + 6]];
  const y = m[offset + 7] ? Number(m[offset + 7]) : null;
  if (!month || month > 12 || d < 1 || d > 31) return null;
  return { d, m: month, y };
}

function toDay(p: DatePart, year: number): string | null {
  const day = `${year}-${pad(p.m)}-${pad(p.d)}`;
  return isValidDay(day) ? day : null;
}

/** Rok pro datum bez roku: nejbližší výskyt od `today` (nejdřív 30 dní zpět). */
function inferYear(p: DatePart, today: string, hint: number | null): number {
  if (hint) return hint;
  const year = Number(today.slice(0, 4));
  const candidate = `${year}-${pad(p.m)}-${pad(p.d)}`;
  return candidate < addDays(today, -30) ? year + 1 : year;
}

type FoundRange = { startDay: string; endDay: string; span: Span };

/** Najde v řádku první datum nebo rozsah dat. */
function findDateRange(folded: string, today: string, yearHint: number | null): FoundRange | null {
  // „12.–16. 1. 2027“ (rozsah dnů v jednom měsíci)
  const dayRange = new RegExp(`(\\d{1,2})\\.${DASH}(\\d{1,2})\\.\\s*(?:(\\d{1,2})\\.|(${MONTH_RE})\\b)\\s*(\\d{4})?`, 'i').exec(folded);
  const full = new RegExp(`${DATE_SRC}(?:${DASH}${DATE_SRC})?`, 'i').exec(folded);

  if (dayRange && (!full || dayRange.index <= full.index)) {
    const month = dayRange[3] ? Number(dayRange[3]) : MONTHS[dayRange[4]];
    const y = dayRange[5] ? Number(dayRange[5]) : null;
    const a: DatePart = { d: Number(dayRange[1]), m: month, y };
    const b: DatePart = { d: Number(dayRange[2]), m: month, y };
    const year = y ?? inferYear(a, today, yearHint);
    const startDay = toDay(a, year);
    const endDay = toDay(b, year);
    if (startDay && endDay && month <= 12) return { startDay, endDay: endDay < startDay ? startDay : endDay, span: { start: dayRange.index, end: dayRange.index + dayRange[0].length } };
  }
  if (!full) return null;
  const a = readDate(full, 0);
  if (!a) return null;
  const b = full[8] !== undefined || full[11] !== undefined ? readDate(full, 7) : null;
  let startYear: number;
  let endYear: number;
  if (b) {
    endYear = b.y ?? a.y ?? inferYear(b, today, yearHint);
    startYear = a.y ?? (a.m > b.m ? endYear - 1 : endYear);
  } else {
    startYear = a.y ?? inferYear(a, today, yearHint);
    endYear = startYear;
  }
  const startDay = toDay(a, startYear);
  if (!startDay) return null;
  const endDay = b ? toDay(b, endYear) : startDay;
  return { startDay, endDay: endDay && endDay >= startDay ? endDay : startDay, span: { start: full.index, end: full.index + full[0].length } };
}

const TIME_RE = /\b(?:v|od|at|from)?\s*([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s*(?:[-–—]|do|to|until)\s*([01]?\d|2[0-3])[:.]([0-5]\d))?\b(?!\.\d)/i;

function findTime(text: string): { start: string; end: string | null; span: Span } | null {
  const m = TIME_RE.exec(text);
  if (!m) return null;
  const start = `${pad(Number(m[1]))}:${m[2]}`;
  const end = m[3] ? `${pad(Number(m[3]))}:${m[4]}` : null;
  if (!isValidTime(start) || (end && !isValidTime(end))) return null;
  return { start, end, span: { start: m.index, end: m.index + m[0].length } };
}

/** Známá místnost jako samostatné slovo/dvojslovo (CAL-034), nebo kód učebny typu „E 105“. */
function findRoom(text: string): { room_key: CalendarRoomKey | null; location: string; span: Span } | null {
  const words = [...text.matchAll(/[^\s,;()]+/g)];
  for (let size = 2; size >= 1; size -= 1) {
    for (let i = 0; i + size <= words.length; i += 1) {
      const slice = words.slice(i, i + size);
      const raw = slice.map((w) => w[0]).join(' ');
      const compact = foldText(raw).replace(/[^a-z0-9]/g, '');
      const room = CALENDAR_ROOMS.find((r) => (r.aliases as readonly string[]).includes(compact));
      if (room) {
        const start = slice[0].index ?? 0;
        const last = slice[slice.length - 1];
        return { room_key: room.key, location: room.label, span: { start, end: (last.index ?? 0) + last[0].length } };
      }
    }
  }
  const code = /\b(?:mistnost|ucebna|room|v)?\s*\b([A-Z]{1,2})\s?(\d{2,3})\b/.exec(text);
  if (code) {
    const location = `${code[1]}${code[2]}`;
    return { room_key: matchRoom(location), location, span: { start: code.index, end: code.index + code[0].length } };
  }
  return null;
}

const CATEGORY_KEYWORDS: Array<[CalendarCategory, RegExp]> = [
  ['holiday', /(prazdnin|svatek|statni svatek|rektorsk[yeé] (den|volno)|dekansk[yeé] (den|volno)|volno\b|holiday|vacation)/],
  ['deadline', /(uzaverk|deadline|termin (podani|odevzdani|prihlase)|nejpozdeji|odevzdani|podani|due\b)/],
  ['meeting', /(schuze|porada|zasedani|valna hromada|meeting)/],
  ['academic', /(vyuk|zkouskov|semestr|imatrikul|promoc|zapis|akademick|statni zaverec|zkousk|teaching|exam|enrol)/],
  ['pr', /(instagram|facebook|kampan|prispevek|\bpost\b|newsletter)/],
];

export function guessCategory(text: string, fallback: CalendarCategory): CalendarCategory {
  const folded = foldText(text);
  for (const [category, re] of CATEGORY_KEYWORDS) if (re.test(folded)) return category;
  return fallback;
}

const TENTATIVE_WORDS_RE = /(?<!\p{L})(p[řr]edb[ěe][žz]n[ěeý]|bude up[řr]esn[ěe]no|tbd|tba)(?!\p{L})/giu;
const TENTATIVE_RE = /(\?|predbezn|bude upresnen|tbd|tba|neni potvrzen|tentative)/;

function cutSpans(text: string, spans: Span[]): string {
  let out = text;
  for (const span of [...spans].sort((a, b) => b.start - a.start)) out = `${out.slice(0, span.start)} ${out.slice(span.end)}`;
  return out;
}

function cleanTitle(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/^[\s:;,.–—\-•*|]+|[\s:;,–—\-•*|(]+$/g, '')
    .replace(/\s+(v|od|do|at|from|on)$/i, '')
    .trim()
    .slice(0, 200);
}

/**
 * Jeden řádek → návrh termínu, nebo null (řádek bez data). Datum a čas se hledají v textu bez diakritiky;
 * název se vyřízne z originálu, pokud má stejnou délku (pozice znaků pak sedí), jinak z textu bez diakritiky.
 */
export function extractFromLine(
  line: string,
  opts: { today: string; yearHint?: number | null; category?: CalendarCategory | 'auto'; scope: CalendarScope; page?: number | null },
): CalendarDraft | null {
  const original = line.replace(/\s+/g, ' ').trim();
  if (original.length < 6 || original.length > 400) return null;
  const folded = foldText(original);
  const sameLength = folded.length === original.length;
  const date = findDateRange(folded, opts.today, opts.yearHint ?? null);
  if (!date) return null;
  const spans: Span[] = [date.span];
  const rest = cutSpans(folded, spans);
  const time = findTime(rest);
  const base = sameLength ? original : folded;
  let titleSource = cutSpans(base, spans);
  let startTime: string | null = null;
  let endTime: string | null = null;
  if (time) {
    startTime = time.start;
    endTime = time.end;
    titleSource = `${titleSource.slice(0, time.span.start)} ${titleSource.slice(time.span.end)}`;
  }
  const room = findRoom(titleSource);
  if (room) titleSource = `${titleSource.slice(0, room.span.start)} ${titleSource.slice(room.span.end)}`;
  const title = cleanTitle(titleSource.replace(TENTATIVE_WORDS_RE, ''));
  if (title.length < 2) return null;
  const category = opts.category && opts.category !== 'auto' ? opts.category : guessCategory(original, 'academic');
  return {
    title,
    startDay: date.startDay,
    endDay: date.endDay,
    startTime,
    endTime: startTime ? endTime : null,
    category,
    scope: opts.scope,
    room_key: room?.room_key ?? null,
    location: room ? room.location : '',
    is_tentative: TENTATIVE_RE.test(folded),
    // Výuka a zkouškové jako pozadí akademického roku (CAL-014).
    is_background: category === 'academic' && /(vyuk|zkouskov|semestr|teaching|exam period)/.test(folded) && date.endDay !== date.startDay,
    source_page: opts.page ?? null,
    source_text: original.slice(0, 400),
    external_uid: null,
  };
}

export const MAX_EXTRACTED = 400;

/** Text (stránky PDF nebo vložený text) → návrhy. Duplicitní řádky v rámci jednoho souboru se sloučí. */
export function extractDrafts(
  pages: string[],
  opts: { today: string; category: CalendarCategory | 'auto'; scope: CalendarScope },
): CalendarDraft[] {
  const out: CalendarDraft[] = [];
  const seen = new Set<string>();
  pages.forEach((pageText, index) => {
    for (const line of pageText.split(/\r?\n/)) {
      const draft = extractFromLine(line, { ...opts, page: pages.length > 1 ? index + 1 : null });
      if (!draft) continue;
      const key = `${draft.startDay}|${draft.endDay}|${foldText(draft.title)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(draft);
      if (out.length >= MAX_EXTRACTED) return;
    }
  });
  return out;
}

/**
 * Rychlé zadání (CAL-042): „Schůze zítra 18:00 A341“, „Uzávěrka grantu 15. 3.“, „pátek 19:00 Pub kvíz Klub B?“.
 * Vrací null, když se nepodaří najít datum ani den v týdnu.
 */
export function parseQuickText(input: string, today: string): CalendarDraft | null {
  const original = input.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!original) return null;
  const folded = foldText(original);
  const sameLength = folded.length === original.length;
  let startDay: string | null = null;
  let endDay: string | null = null;
  const spans: Span[] = [];

  const rel = /\b(dnes|dneska|today|zitra|tomorrow|pozitri)\b/.exec(folded);
  if (rel) {
    const offset = rel[1] === 'zitra' || rel[1] === 'tomorrow' ? 1 : rel[1] === 'pozitri' ? 2 : 0;
    startDay = addDays(today, offset);
    spans.push({ start: rel.index, end: rel.index + rel[0].length });
  } else {
    const wd = new RegExp(`\\b(?:(?:v|ve|on)\\s+)?(?:(pristi|next)\\s+)?(${Object.keys(WEEKDAYS).join('|')})\\b`).exec(folded);
    const date = findDateRange(folded, today, null);
    if (date && (!wd || date.span.start <= wd.index)) {
      startDay = date.startDay;
      endDay = date.endDay;
      spans.push(date.span);
    } else if (wd) {
      const target = WEEKDAYS[wd[2]];
      let diff = (target - weekdayIndex(today) + 7) % 7;
      if (diff === 0) diff = 7;
      if (wd[1]) diff += 7;
      startDay = addDays(today, diff);
      spans.push({ start: wd.index, end: wd.index + wd[0].length });
    }
  }
  if (!startDay) return null;

  let rest = cutSpans(sameLength ? original : folded, spans);
  const time = findTime(foldText(rest).length === rest.length ? rest : foldText(rest));
  let startTime: string | null = null;
  let endTime: string | null = null;
  if (time) {
    startTime = time.start;
    endTime = time.end;
    rest = `${rest.slice(0, time.span.start)} ${rest.slice(time.span.end)}`;
  }
  const room = findRoom(rest);
  if (room) rest = `${rest.slice(0, room.span.start)} ${rest.slice(room.span.end)}`;
  const title = cleanTitle(rest.replace(/\?/g, ''));
  if (!title) return null;
  return {
    title,
    startDay,
    endDay: endDay ?? startDay,
    startTime,
    endTime,
    category: guessCategory(original, 'event'),
    scope: 'pupen',
    room_key: room?.room_key ?? null,
    location: room?.location ?? '',
    is_tentative: TENTATIVE_RE.test(folded),
    is_background: false,
    source_page: null,
    source_text: original,
    external_uid: null,
  };
}

// ---------------------------------------------------------------------------
// iCalendar (.ics) import (CAL-012)
// ---------------------------------------------------------------------------
export const MAX_ICS_EVENTS = 1000;

function unescapeIcs(value: string): string {
  return value.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();
}

/** DTSTART/DTEND → pražské datum/čas. Časy se Z jsou UTC; bez Z (i s TZID) se berou jako místní pražský čas. */
function icsDate(params: string, value: string): { day: string; time: string | null } | null {
  const v = value.trim();
  if (/VALUE=DATE(?!-)/i.test(params) || /^\d{8}$/.test(v)) {
    const day = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
    return isValidDay(day) ? { day, time: null } : null;
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!m) return null;
  if (m[7]) {
    const local = toPragueDayTime(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])));
    return { day: local.day, time: local.time };
  }
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  const time = `${m[4]}:${m[5]}`;
  return isValidDay(day) && isValidTime(time) ? { day, time } : null;
}

export function parseIcs(text: string, opts: { category: CalendarCategory | 'auto'; scope: CalendarScope }): CalendarDraft[] {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const out: CalendarDraft[] = [];
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  for (const block of blocks) {
    const body = block.split(/END:VEVENT/i)[0];
    const props = new Map<string, { params: string; value: string }>();
    for (const line of body.split(/\r?\n/)) {
      const m = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/i.exec(line);
      if (m && !props.has(m[1].toUpperCase())) props.set(m[1].toUpperCase(), { params: m[2] ?? '', value: m[3] });
    }
    const summary = props.get('SUMMARY');
    const dtstart = props.get('DTSTART');
    if (!summary || !dtstart) continue;
    if (/^CANCELLED$/i.test(props.get('STATUS')?.value.trim() ?? '')) continue;
    const start = icsDate(dtstart.params, dtstart.value);
    if (!start) continue;
    const dtend = props.get('DTEND');
    const end = dtend ? icsDate(dtend.params, dtend.value) : null;
    let endDay = start.day;
    let endTime: string | null = null;
    if (end) {
      if (start.time === null && end.time === null) endDay = addDays(end.day, -1) >= start.day ? addDays(end.day, -1) : start.day; // DTEND u dat je exkluzivní
      else {
        endDay = end.day >= start.day ? end.day : start.day;
        endTime = end.time;
      }
    }
    const title = unescapeIcs(summary.value).slice(0, 200);
    if (!title) continue;
    const location = unescapeIcs(props.get('LOCATION')?.value ?? '').slice(0, 200);
    const category = opts.category !== 'auto' ? opts.category : guessCategory(title, 'event');
    out.push({
      title,
      startDay: start.day,
      endDay,
      startTime: start.time,
      endTime: start.time ? endTime : null,
      category,
      scope: opts.scope,
      room_key: matchRoom(location),
      location,
      is_tentative: /^TENTATIVE$/i.test(props.get('STATUS')?.value.trim() ?? ''),
      is_background: false,
      source_page: null,
      source_text: unescapeIcs(props.get('DESCRIPTION')?.value ?? '').slice(0, 400),
      external_uid: (props.get('UID')?.value.trim() ?? '').slice(0, 300) || null,
    });
    if (out.length >= MAX_ICS_EVENTS) break;
  }
  return out;
}

export function looksLikeIcs(text: string): boolean {
  return /BEGIN:VCALENDAR/i.test(text.slice(0, 2000));
}
