/**
 * Vytěžení termínů z PDF harmonogramu akademického roku (ČZU / fakulty).
 * Souřadnicové parsování: vstupem jsou textové položky s pozicí X/Y (pdf.js getTextContent).
 */

import { buildScheduleFingerprint } from './fingerprint';

export const SCHEDULE_SCOPES = ['CZU', 'FAPPZ', 'PEF', 'TF', 'FLD', 'FZP', 'FTZ', 'IVP', 'OTHER'] as const;
export type ScheduleScope = (typeof SCHEDULE_SCOPES)[number];
export const STUDY_FORMS = ['all', 'full_time', 'combined'] as const;
export type StudyForm = (typeof STUDY_FORMS)[number];
export const SCHEDULE_CATEGORIES = [
  'teaching',
  'exam',
  'holiday',
  'admission',
  'state_exam',
  'graduation',
  'scholarship',
  'consultation',
  'event',
  'deadline',
  'other',
] as const;
export type ScheduleCategory = (typeof SCHEDULE_CATEGORIES)[number];

/** Krátké štítky působnosti (CZ / EN zkratky fakult). */
export const SCOPE_LABELS: Record<ScheduleScope, { cs: string; en: string }> = {
  CZU: { cs: 'ČZU', en: 'CZU' },
  FAPPZ: { cs: 'FAPPZ', en: 'FAFNR' },
  PEF: { cs: 'PEF', en: 'FEM' },
  TF: { cs: 'TF', en: 'FE' },
  FLD: { cs: 'FLD', en: 'FFWS' },
  FZP: { cs: 'FŽP', en: 'FES' },
  FTZ: { cs: 'FTZ', en: 'FTA' },
  IVP: { cs: 'IVP', en: 'IEC' },
  OTHER: { cs: 'Jiné', en: 'Other' },
};

export type ExtractedScheduleRow = {
  key: string;
  selected: boolean;
  title: string;
  title_en: string | null;
  start_date: string;
  end_date: string | null;
  category: ScheduleCategory;
  scope: ScheduleScope;
  study_form: StudyForm;
  academic_year: string | null;
  /** Místo konání / místnosti (pokud jsou v PDF uvedené). */
  location: string | null;
  page: number;
  raw: string;
  /** Doplňuje endpoint parse-pdf porovnáním s DB. */
  isDuplicate?: boolean;
  existingId?: string;
  hasDiff?: boolean;
};

export type ScheduleExtractResult = {
  academic_year: string | null;
  document_scope: ScheduleScope;
  source_document: string;
  pages: number;
  /** Přeskočené stránky (úvodní listy předpisu, anglická příloha). */
  skipped_pages: number;
  /** annex = rozpoznány přílohy harmonogramu ČZU, generic = obecný řádkový režim. */
  layout: 'annex' | 'generic';
  rows: ExtractedScheduleRow[];
};

/** Textová položka PDF s pozicí (x, y = levý dolní roh v bodech, fs = velikost písma). */
export type LayoutItem = { str: string; x: number; y: number; w: number; fs: number };
export type LayoutPage = { xMin: number; xMax: number; yMin: number; yMax: number; items: LayoutItem[] };

/* ------------------------------------------------------------------ */
/* Rozpoznávání fakult, kategorií a sekcí                              */
/* ------------------------------------------------------------------ */

const FACULTY_TOKEN = /(?:^|[^\p{L}])(FAPPZ|FAFNR|PEF|FEM|TF|FE|FLD|FFWS|FŽP|FZP|FES|FTZ|FTA|IVP|IEC)(?![\p{L}])/u;
const FACULTY_MAP: Record<string, ScheduleScope> = {
  FAPPZ: 'FAPPZ', FAFNR: 'FAPPZ', PEF: 'PEF', FEM: 'PEF', TF: 'TF', FE: 'TF', FLD: 'FLD', FFWS: 'FLD',
  FŽP: 'FZP', FZP: 'FZP', FES: 'FZP', FTZ: 'FTZ', FTA: 'FTZ', IVP: 'IVP', IEC: 'IVP',
};

/** Zkratka fakulty v krátkém textu (buňce). */
export function facultyIn(text: string): ScheduleScope | null {
  const m = text.match(FACULTY_TOKEN);
  return m ? FACULTY_MAP[m[1]] ?? null : null;
}

const FACULTY_NAMES: Array<[ScheduleScope, RegExp]> = [
  ['FAPPZ', /agrobiologie|Agrobiology/i],
  ['PEF', /provozně\s*ekonomick|Economics and Management/i],
  ['TF', /technick[áé] fakult|Faculty of Engineering/i],
  ['FLD', /lesnick[áé] a dřevařsk|Forestry and Wood/i],
  ['FZP', /životního prostředí|Environmental Sciences/i],
  ['FTZ', /tropického zemědělství|Tropical AgriSciences/i],
  ['IVP', /Institut vzdělávání a poradenství|Institute of Education and Communication/i],
];

export function detectFaculty(text: string): ScheduleScope | null {
  const f = facultyIn(text);
  if (f) return f;
  for (const [scope, re] of FACULTY_NAMES) if (re.test(text)) return scope;
  return null;
}

/** Akce, které nepřebírají kategorii ani prefix sekce (DOD bývá pod „Přijímací řízení“). */
const EVENT_NAME_RE = /(?:(?<![\p{L}])dn[yůíeě]*|(?<![\p{L}])den)\s+otevřených\s+dveří(?:\s*\([^)]*\))?|rektorsk\S*\s+den|sportovní\s+hry(?:\s+zaměstnanců(?:\s+ČZU)?)?/iu;

export function detectCategory(text: string): ScheduleCategory {
  const t = text.toLowerCase();
  if (EVENT_NAME_RE.test(t)) return 'event';
  if (/státní\S* závěreč|\bszz\b|státní\S* zkouš|státnic|obhajob/.test(t)) return 'state_exam';
  if (/promoc/.test(t)) return 'graduation';
  if (/stipendi/.test(t)) return 'scholarship';
  if (/přijímac|přihlášk|uchazeč/.test(t)) return 'admission';
  if (/konzultac/.test(t)) return 'consultation';
  if (/zkouš/.test(t)) return 'exam';
  if (/prázdnin|volno|vánoc|svátek|rektorsk[ýé] den|děkansk[ýé] den|sportovní den/.test(t)) return 'holiday';
  if (/výuk|semestr|zápis|registrac/.test(t)) return 'teaching';
  if (/imatrikulac/.test(t)) return 'event';
  if (/uzávěrk|odevzd|nejpozději/.test(t)) return 'deadline';
  return 'other';
}

type Section = { kind: 'semester' | 'table' | 'list'; key: string; cs: string; en: string; category: ScheduleCategory; location?: string | null };
const GENERAL: Section = { kind: 'semester', key: 'general', cs: '', en: '', category: 'other' };

function detectSection(text: string): Section | null {
  const t = text.trim();
  if (/^(termíny\s+)?zimní\s+semestr\b/i.test(t)) return { kind: 'semester', key: 'winter', cs: 'zimní semestr', en: 'winter semester', category: 'teaching' };
  if (/^(termíny\s+)?letní\s+semestr\b/i.test(t)) return { kind: 'semester', key: 'summer', cs: 'letní semestr', en: 'summer semester', category: 'teaching' };
  if (/přijímací\s+řízení/i.test(t)) return { kind: 'table', key: 'admission', cs: 'Přijímací řízení', en: 'Admission procedure', category: 'admission' };
  if (/(termíny\s+)?státní\S*\s+(závěrečn\S*\s+)?zkouš/i.test(t)) return { kind: 'table', key: 'state_exam', cs: 'Státní zkoušky', en: 'State exams', category: 'state_exam' };
  if (/promoc/i.test(t)) return { kind: 'table', key: 'graduation', cs: 'Promoce', en: 'Graduation', category: 'graduation' };
  if (/imatrikulac/i.test(t)) {
    // „Imatrikulace a Úvod do studia - termíny - Aula“ → místo z poslední části nadpisu
    const tail = t.split(/\s[-–—]\s/).slice(1).pop() || '';
    const location = extractLocation(tail) || (tail && !/termín/i.test(tail) && tail.length <= 40 ? cleanLabel(tail) : null) || extractLocation(t);
    return { kind: 'table', key: 'matriculation', cs: 'Imatrikulace', en: 'Matriculation', category: 'event', location };
  }
  if (/stipendi/i.test(t)) return { kind: 'list', key: 'scholarship', cs: 'Stipendia', en: 'Scholarships', category: 'scholarship' };
  return null;
}

function degreeOf(text: string): string | null {
  const t = text.trim();
  if (/^bc\.?$|bakalář/i.test(t)) return 'Bc.';
  if (/^n?mg(r)?\.?$|navazující|magistr/i.test(t)) return 'Mgr.';
  if (/^ph\.?\s*d\.?$|doktorsk/i.test(t)) return 'Ph.D.';
  return null;
}

/** Řádky, které nikdy nejsou termínem: podpisy, účinnost, číslování stran. */
const NOISE = /\brektor(ka)?\b|\bděkan(ka)?\b|V\s+Praze\s+dne|Účinnost|nabývá\s+účinnosti|Ph\.\s?D\.,|^\s*Datum\b|\bpodpis|^\s*Strana\s+\d|^\s*\d+\s*(\/|z)\s*\d+\s*$|^\s*-\s*\d+\s*-\s*$/i;
const ANNEX_RE = /^\s*(?:P[řr][íi]loha|Annex|Appendix)\s*(?:č\.|c\.|č|No\.?)?\s*(\d)\b/i;

/** Tvrdý filtr názvu: aspoň 3 písmena a max. 40 % číslic / teček / pomlček. */
export function isSaneTitle(title: string) {
  const t = title.trim();
  const letters = (t.match(/\p{L}/gu) || []).length;
  if (letters < 3) return false;
  const compact = t.replace(/\s+/g, '');
  const junk = (compact.match(/[\d.\-–—\/,;:]/g) || []).length;
  if (compact.length && junk / compact.length > 0.4) return false;
  return !NOISE.test(t);
}

function cleanLabel(s: string) {
  return s
    .replace(/\b(od|do|až|dne|v termínu|termín)\s*$/i, '')
    .replace(/^[\s\-–—:;,.()•·*|]+|[\s\-–—:;,(•·*|]+$/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/* ------------------------------------------------------------------ */
/* Místa konání / učebny                                               */
/* ------------------------------------------------------------------ */

const LOCATION_PATTERNS: RegExp[] = [
  /\bKnihovn[aěy]\s+ČZU\b/iu,
  /(?<![\p{L}])Aul[aeyu](?:\s+ČZU)?(?![\p{L}])/u,
  /(?<![\p{L}])(?:učebn[aěy]|posluchárn[aěy]|místnost[iy]?|cvičebn[aěy]|laboratoř[ei]?)\s+(?:č\.\s*)?[\p{Lu}\d][\p{L}\d.\-\/]{0,10}(?:\s+(?:[IVX]{1,4}|\d{1,4}))?/iu,
  /(?<![\p{L}])(?:v\s+)?budov[aěy]\s+[\p{Lu}\d][\p{L}\d.\-]{0,8}/iu,
  /(?<![\p{L}])(?:místo\s+konání|místo)\s*:\s*[^,;]{2,40}/iu,
];

/** Najde zmínku o místě/učebně v textu (Aula, Knihovna ČZU, učebna E 107, místo: …). */
export function extractLocation(text: string): string | null {
  const t = String(text || '');
  for (const re of LOCATION_PATTERNS) {
    const m = t.match(re);
    if (m) {
      const v = m[0].replace(/^(?:v\s+)?(?:místo\s+konání|místo)\s*:\s*/i, '').replace(/^v\s+/i, '').trim();
      if (v.length >= 3) return v.charAt(0).toUpperCase() + v.slice(1);
    }
  }
  return null;
}

const TIME_RANGE_RE = /^\s*(\d{1,2})[:.](\d{2})\s*(?:h\s*)?[-–—]\s*(\d{1,2})[:.](\d{2})\s*(?:h(?:od)?\.?)?\s*$/i;
/** „8:00 - 12:00“ → „8:00–12:00“ (jinak null). */
function timeRange(text: string): string | null {
  const m = text.match(TIME_RANGE_RE);
  return m ? `${Number(m[1])}:${m[2]}–${Number(m[3])}:${m[4]}` : null;
}

/** Sloučí seznam místností: rozdělí čárkami, odstraní prázdné a duplicitní položky. */
function mergeRooms(parts: string[]): string {
  const out: string[] = [];
  for (const p of parts.join(', ').split(/\s*[,;]\s*/)) {
    const v = p.replace(/\s{2,}/g, ' ').trim();
    if (v && !out.some((o) => o.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out.join(', ');
}

/* ------------------------------------------------------------------ */
/* Datumy (den vždy první, nikdy se neprohazuje s měsícem)             */
/* ------------------------------------------------------------------ */

type AcademicYear = { from: number; to: number };
type DateHit = { start: string; end: string | null; index: number; length: number };

const pad = (n: number) => String(n).padStart(2, '0');
function iso(y: number, m: number, d: number) {
  if (!Number.isInteger(y) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

// d1.[m1.][y1] - d2.m2.[y2]   např. 02.-03.10. | 02. - 03.10. | 28.09.-02.10. | 1. 2. 2027 – 5. 2. 2027
const RANGE_RE = /(?<![\d.])(\d{1,2})\.\s*(?:(\d{1,2})\.\s*)?((?:19|20)\d{2})?\s*(?:[-–—]|\bdo\b)\s*(\d{1,2})\.\s*(\d{1,2})(?:\.|(?!\d))\s*((?:19|20)\d{2})?/g;
// d.m.[y]   např. 22.09. | 22. 9. 2026
const SINGLE_RE = /(?<![\d.])(\d{1,2})\.\s*(\d{1,2})(?:\.|(?![\d]))\s*((?:19|20)\d{2})?/g;

export function findDates(text: string, ay: AcademicYear | null): DateHit[] {
  const yearFor = (m: number) => (ay ? (m >= 9 ? ay.from : ay.to) : null);
  const hits: DateHit[] = [];
  const used: Array<[number, number]> = [];
  for (const m of text.matchAll(RANGE_RE)) {
    const d1 = Number(m[1]);
    const d2 = Number(m[4]);
    const m2 = Number(m[5]);
    const m1 = m[2] ? Number(m[2]) : m2;
    let y1 = m[3] ? Number(m[3]) : null;
    let y2 = m[6] ? Number(m[6]) : null;
    if (y2 == null && y1 != null) y2 = m2 < m1 ? y1 + 1 : y1;
    if (y1 == null && y2 != null) y1 = m1 > m2 ? y2 - 1 : y2;
    if (y1 == null) y1 = yearFor(m1);
    if (y2 == null) y2 = yearFor(m2);
    if (y1 == null || y2 == null) continue;
    let start = iso(y1, m1, d1);
    let end = iso(y2, m2, d2);
    if (start && end && end < start) end = iso(y1 + (m2 < m1 ? 1 : 0), m2, d2);
    if (!start || !end || end < start) continue;
    hits.push({ start, end: end === start ? null : end, index: m.index ?? 0, length: m[0].length });
    used.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  }
  for (const m of text.matchAll(SINGLE_RE)) {
    const at = m.index ?? 0;
    if (used.some(([a, b]) => at >= a && at < b)) continue;
    const mo = Number(m[2]);
    const y = m[3] ? Number(m[3]) : yearFor(mo);
    const start = y ? iso(y, mo, Number(m[1])) : null;
    if (start) hits.push({ start, end: null, index: at, length: m[0].length });
  }
  return hits.sort((a, b) => a.index - b.index);
}

export function detectAcademicYear(text: string) {
  for (const m of text.matchAll(/(20\d{2})\s*[/–-]\s*(20\d{2}|\d{2})\b/g)) {
    const a = Number(m[1]);
    const b = m[2].length === 2 ? Math.floor(a / 100) * 100 + Number(m[2]) : Number(m[2]);
    if (b === a + 1) return `${a}/${b}`;
  }
  return null;
}

function academicYearFromFileName(name: string) {
  const full = detectAcademicYear(name);
  if (full) return full;
  const m = name.match(/(?:^|\D)(\d{2})\s*[-_/]\s*(\d{2})(?:\D|$)/);
  if (m && Number(m[2]) === Number(m[1]) + 1) return `20${m[1]}/20${m[2]}`;
  return null;
}

/* ------------------------------------------------------------------ */
/* Skládání řádků a buněk ze souřadnic                                 */
/* ------------------------------------------------------------------ */

type Seg = { text: string; x0: number; x1: number; cx: number };
type Line = { y: number; fs: number; items: LayoutItem[]; segs: Seg[]; text: string };

function joinItems(items: LayoutItem[]) {
  let out = '';
  let prevEnd: number | null = null;
  for (const it of items) {
    if (prevEnd != null && it.x - prevEnd > 0.15 * it.fs && !out.endsWith(' ')) out += ' ';
    out += it.str;
    prevEnd = it.x + it.w;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function buildLines(items: LayoutItem[]): Line[] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: Array<{ y: number; fs: number; items: LayoutItem[] }> = [];
  for (const it of sorted) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(last.y - it.y) <= Math.max(2, 0.4 * Math.min(last.fs, it.fs))) last.items.push(it);
    else groups.push({ y: it.y, fs: it.fs, items: [it] });
  }
  return groups.map((g) => {
    const its = g.items.sort((a, b) => a.x - b.x);
    const segs: Seg[] = [];
    let cur: LayoutItem[] = [];
    const flush = () => {
      if (!cur.length) return;
      const x0 = cur[0].x;
      const x1 = Math.max(...cur.map((c) => c.x + c.w));
      const text = joinItems(cur);
      if (text) segs.push({ text, x0, x1, cx: (x0 + x1) / 2 });
      cur = [];
    };
    for (const it of its) {
      const prev = cur[cur.length - 1];
      if (prev && it.x - (prev.x + prev.w) > Math.max(5, 0.8 * it.fs)) flush();
      cur.push(it);
    }
    flush();
    return { y: g.y, fs: g.fs, items: its, segs, text: segs.map((s) => s.text).join('  ') };
  });
}

/* ------------------------------------------------------------------ */
/* Sběr výsledků                                                       */
/* ------------------------------------------------------------------ */

type Draft = Omit<ExtractedScheduleRow, 'key' | 'selected' | 'title'> & { base: string; suffix: string; colKey?: string };

class Collector {
  rows: Draft[] = [];
  /** Místnosti na konzultace (příloha 3) podle klíče sloupce, např. „FAPPZ Bc.“. */
  rooms = new Map<string, string[]>();
  constructor(public ay: AcademicYear | null, public academicYear: string | null) {}
  push(d: Omit<Draft, 'academic_year' | 'start_date' | 'end_date' | 'location'> & { location?: string | null }, hits: DateHit[]) {
    const idx: number[] = [];
    for (const h of hits) {
      idx.push(this.rows.length);
      this.rows.push({ ...d, location: d.location || null, academic_year: this.academicYear, start_date: h.start, end_date: h.end });
    }
    return idx;
  }
}

/** Zpracování jednoho sloupce / poloviny stránky řádek po řádku (sekce, fakultní tabulky). */
function processColumn(lines: Line[], c: Collector, page: number, opts: { scope: ScheduleScope; form: StudyForm }) {
  let section: Section = GENERAL;
  let header: Seg[] = [];
  let lastFaculty: ScheduleScope | null = null;
  let pending = '';
  let lastIdx: number[] = [];

  for (const line of lines) {
    if (NOISE.test(line.text) || ANNEX_RE.test(line.text)) {
      lastIdx = [];
      continue;
    }
    const dated = line.segs.map((s) => ({ s, hits: findDates(s.text, c.ay) }));
    const dateSegs = dated.filter((d) => d.hits.length);
    const labelSegs = dated.filter((d) => !d.hits.length).map((d) => d.s);

    if (!dateSegs.length) {
      const sec = line.text.length < 80 ? detectSection(line.text) : null;
      if (sec) {
        section = sec;
        header = [];
        lastFaculty = null;
        pending = '';
        lastIdx = [];
        continue;
      }
      if (section.kind === 'table') {
        const fac = facultyIn(line.text);
        if (fac && line.segs.length === 1) lastFaculty = fac;
        else header = line.segs;
        lastIdx = [];
        continue;
      }
      const text = cleanLabel(line.text);
      if (/^[a-zá-ž(]/.test(text) && lastIdx.length && !pending) {
        for (const i of lastIdx) c.rows[i].base = `${c.rows[i].base} ${text}`.trim();
        continue;
      }
      if (text.length <= 90 && !/harmonogram|akademick\S* rok|příloha/i.test(text)) {
        pending = pending && /^[a-zá-ž(]/.test(text) ? `${pending} ${text}` : text;
      } else pending = '';
      lastIdx = [];
      continue;
    }

    // Řádek s termíny
    const rowFaculty = labelSegs.map((s) => facultyIn(s.text)).find(Boolean) || null;
    const labelText = cleanLabel(
      labelSegs
        .map((s) => s.text)
        .join(' ')
        .replace(new RegExp(FACULTY_TOKEN.source, 'gu'), ' '),
    );
    const raw = line.text.slice(0, 400);

    if (section.kind !== 'table') {
      const sec = detectSection(labelText);
      if (sec && sec.kind === 'semester') section = sec;
    }

    if (section.kind === 'table') {
      if (rowFaculty) lastFaculty = rowFaculty;
      lastIdx = [];
      // Akce uvnitř tabulkové sekce: čistý název bez prefixu sekce
      const eventName = EVENT_NAME_RE.test(labelText) ? labelText : line.text.match(EVENT_NAME_RE)?.[0];
      if (eventName) {
        const scope = rowFaculty || opts.scope;
        const fac = SCOPE_LABELS[scope];
        const en = /otevřených\s+dveří/i.test(eventName)
          ? `Open Day${/většina\s+fakult/i.test(eventName) ? ' (most faculties)' : ''} (${fac.en})`
          : null;
        lastIdx.push(
          ...c.push(
            { base: `${eventName} (${fac.cs})`, suffix: '', title_en: en, category: 'event', scope, study_form: opts.form, page, raw, location: extractLocation(line.text) },
            dateSegs.flatMap((d) => d.hits),
          ),
        );
        continue;
      }
      for (const { s, hits } of dateSegs) {
        const head = header.length
          ? header.reduce((best, h) => (Math.abs(h.cx - s.cx) < Math.abs(best.cx - s.cx) ? h : best), header[0])
          : null;
        const headFaculty = head ? facultyIn(head.text) : null;
        const scope = rowFaculty || headFaculty || lastFaculty || opts.scope;
        const headText = head && !headFaculty && !/^fakulta|^faculty|^součást/i.test(head.text) ? cleanLabel(head.text) : '';
        const degree = (headText && degreeOf(headText)) || degreeOf(labelText) || null;
        const qual = degree || (headText && headText.length <= 40 ? headText.toLowerCase() : '') || (labelText.length <= 40 ? labelText : '');
        const fac = SCOPE_LABELS[scope];
        const base = `${section.cs}${qual ? ` – ${qual}` : ''} (${fac.cs})`;
        const en = `${section.en}${degree ? ` – ${degree}` : ''} (${fac.en})`;
        const time = headText ? timeRange(headText) : null;
        const place = extractLocation(line.text) || section.location || null;
        const location = place && time ? `${place}, ${time}` : place;
        lastIdx.push(
          ...c.push({ base, suffix: '', title_en: en, category: section.category, scope, study_form: opts.form, page, raw, location }, hits),
        );
      }
      continue;
    }

    const label = labelText || pending;
    pending = '';
    const scope = rowFaculty || opts.scope;
    const cat = detectCategory(label);
    const suffix = section.kind === 'semester' && section.cs && !/semestr/i.test(label) ? ` – ${section.cs}` : '';
    lastIdx = c.push(
      {
        base: label,
        suffix,
        title_en: null,
        category: cat !== 'other' ? cat : section.category,
        scope,
        study_form: opts.form,
        page,
        raw,
        location: extractLocation(line.text) || section.location || null,
      },
      dateSegs.flatMap((d) => d.hits),
    );
  }
}

type CombinedColumn = { label: string; labelEn: string; scope: ScheduleScope; cx: number };
type CombinedState = { columns: CombinedColumn[] | null; sem: 'zimní' | 'letní' | null; block: boolean; other: string; rooms: boolean };

const HEADER_CELL = /^\s*(?:FAPPZ|FAFNR|PEF|FEM|TF|FE|FLD|FFWS|FŽP|FZP|FES|FTZ|FTA|IVP|IEC)\s*\(?\s*(?:Bc\.?|N?Mgr?\.?|Ph\.?\s*D\.?)?\s*\)?\s*$/u;
const WEEKDAY_TIME_RE = /(pondělí|úterý|středa|čtvrtek|pátek|sobota|neděle)\s+(\d{1,2})[:.](\d{2})/iu;

/** Příloha 3 – kombinované studium: sloupce podle X-souřadnic hlaviček fakult. */
function processCombined(lines: Line[], c: Collector, page: number, st: CombinedState) {
  for (const line of lines) {
    if (NOISE.test(line.text) || ANNEX_RE.test(line.text)) continue;
    const anyDates = findDates(line.text, c.ay).length > 0;

    // „Doplňující pedagogické studium: středa 15:45, AIV, zahájení 30.09.2026“
    if (/doplňující\s+pedagogické\s+studium/i.test(line.text)) {
      st.rooms = false;
      const hits = findDates(line.text, c.ay);
      if (!hits.length) continue;
      const wt = line.text.match(WEEKDAY_TIME_RE);
      const when = wt ? `${wt[1].toLowerCase()} ${Number(wt[2])}:${wt[3]}` : '';
      const afterColon = line.text.split(':').slice(1).join(':');
      const place =
        afterColon
          .split(/\s*,\s*/)
          .map((p) => p.trim())
          .find((p) => p && !WEEKDAY_TIME_RE.test(p) && !/zahájen|\d{1,2}\.\s*\d{1,2}\./i.test(p) && p.length <= 30) || null;
      const starts = /zahájen/i.test(line.text);
      c.push(
        {
          base: `Doplňující pedagogické studium${starts ? ' – zahájení' : ''}${when ? ` (${when})` : ''}`,
          suffix: '',
          title_en: `Supplementary teacher training${starts ? ' – start' : ''}${when ? ` (${when})` : ''}`,
          category: 'teaching',
          scope: 'IVP',
          study_form: 'combined',
          page,
          raw: line.text.slice(0, 400),
          location: place,
        },
        hits.slice(0, 1),
      );
      continue;
    }

    // Tabulka „Místnosti na konzultace“ – sběr místností po sloupcích, nikdy negeneruje termíny
    if (/místnosti\s+(na|pro)\s+konzultac/i.test(line.text)) {
      st.rooms = true;
      continue;
    }
    if (st.rooms && anyDates) st.rooms = false;

    // Hlavička fakult (aspoň 3 zkratky v samostatných buňkách)
    const facSegs = line.segs.filter((s) => s.text.length <= 16 && facultyIn(s.text) && (!st.rooms || HEADER_CELL.test(s.text)));
    if (!anyDates && facSegs.length >= 3) {
      st.columns = facSegs.map((s) => {
        const scope = facultyIn(s.text)!;
        const deg = degreeOf(s.text.replace(FACULTY_TOKEN, ' ').trim());
        return { scope, cx: s.cx, label: `${SCOPE_LABELS[scope].cs}${deg ? ` ${deg}` : ''}`, labelEn: `${SCOPE_LABELS[scope].en}${deg ? ` ${deg}` : ''}` };
      });
      continue;
    }
    // Podsloupce Bc. / Mg. pod fakultou
    const degSegs = line.segs.filter((s) => degreeOf(s.text));
    if (st.columns && !anyDates && degSegs.length >= 2 && degSegs.length === line.segs.length) {
      const cols = st.columns;
      const byCol = new Map<number, Seg[]>();
      for (const s of degSegs) {
        const ci = cols.reduce((b, col, i) => (Math.abs(col.cx - s.cx) < Math.abs(cols[b].cx - s.cx) ? i : b), 0);
        byCol.set(ci, [...(byCol.get(ci) || []), s]);
      }
      const next: CombinedColumn[] = [];
      cols.forEach((col, i) => {
        const subs = byCol.get(i) || [];
        if (subs.length >= 2) {
          for (const s of subs) {
            const deg = degreeOf(s.text)!;
            next.push({ scope: col.scope, cx: s.cx, label: `${SCOPE_LABELS[col.scope].cs} ${deg}`, labelEn: `${SCOPE_LABELS[col.scope].en} ${deg}` });
          }
        } else next.push(col);
      });
      st.columns = next.sort((a, b) => a.cx - b.cx);
      continue;
    }
    if (!st.columns) continue;

    const cols = st.columns;
    if (st.rooms) {
      const sp = cols.length > 1 ? Math.min(...cols.slice(1).map((col, i) => col.cx - cols[i].cx)) : 60;
      const lb = cols[0].cx - sp / 2;
      const byCol = new Map<number, LayoutItem[]>();
      for (const it of line.items) {
        const cx = it.x + it.w / 2;
        if (cx < lb) continue;
        const ci = cols.reduce((b, col, i) => (Math.abs(col.cx - cx) < Math.abs(cols[b].cx - cx) ? i : b), 0);
        byCol.set(ci, [...(byCol.get(ci) || []), it]);
      }
      for (const [ci, its] of byCol) {
        const text = joinItems(its.sort((a, b) => a.x - b.x)).replace(/[,;]\s*$/, '');
        if (!text) continue;
        const key = cols[ci].label;
        c.rooms.set(key, [...(c.rooms.get(key) || []), text]);
      }
      continue;
    }
    const spacing = cols.length > 1 ? Math.min(...cols.slice(1).map((col, i) => col.cx - cols[i].cx)) : 60;
    const leftBoundary = cols[0].cx - spacing / 2;
    const left: LayoutItem[] = [];
    const perCol = new Map<number, LayoutItem[]>();
    for (const it of line.items) {
      const cx = it.x + it.w / 2;
      if (cx < leftBoundary) {
        left.push(it);
        continue;
      }
      const ci = cols.reduce((b, col, i) => (Math.abs(col.cx - cx) < Math.abs(cols[b].cx - cx) ? i : b), 0);
      perCol.set(ci, [...(perCol.get(ci) || []), it]);
    }
    const leftText = cleanLabel(joinItems(left));
    if (leftText) {
      const zim = /zimn/i.test(leftText);
      const let_ = /letn/i.test(leftText);
      const blk = /blokov/i.test(leftText);
      if (zim) st.sem = 'zimní';
      if (let_) st.sem = 'letní';
      if (zim || let_ || blk) {
        st.block = blk;
        st.other = '';
      } else if (isSaneTitle(leftText)) {
        st.other = leftText;
        st.block = false;
      }
    }
    for (const [ci, its] of perCol) {
      const text = joinItems(its.sort((a, b) => a.x - b.x));
      const hits = findDates(text, c.ay);
      if (!hits.length) continue;
      const col = cols[ci];
      const semEn = st.sem === 'zimní' ? 'winter' : st.sem === 'letní' ? 'summer' : '';
      const base = st.other
        ? `${st.other} (${col.label})`
        : `${st.block ? 'Bloková výuka' : 'Konzultace'}${st.sem ? ` – ${st.sem} semestr` : ''} (${col.label})`;
      const en = st.other ? null : `${st.block ? 'Block teaching' : 'Consultations'}${semEn ? ` – ${semEn} semester` : ''} (${col.labelEn})`;
      c.push(
        {
          base,
          suffix: '',
          title_en: en,
          category: st.other ? detectCategory(st.other) : st.block ? 'teaching' : 'consultation',
          scope: col.scope,
          study_form: 'combined',
          page,
          raw: `${leftText} | ${text}`.slice(0, 400),
          location: extractLocation(text) || (st.other ? extractLocation(st.other) : null),
          colKey: st.other ? undefined : col.label,
        },
        hits,
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* Hlavní vstup                                                        */
/* ------------------------------------------------------------------ */

const CZU_PATTERN = /\b(ČZU|CZU)\b|rektor|celouniverzit|česká zemědělská univerzita/i;

export function parseScheduleLayout(pages: LayoutPage[], fileName: string): ScheduleExtractResult {
  const pageLines = pages.map((p) => buildLines(p.items));
  const allText = pageLines.map((ls) => ls.map((l) => l.text).join('\n')).join('\n');
  let academicYear = detectAcademicYear(allText) || academicYearFromFileName(fileName);
  if (!academicYear) {
    const years = Array.from(allText.matchAll(/\b(20\d{2})\b/g)).map((m) => Number(m[1]));
    if (years.length) academicYear = `${Math.min(...years)}/${Math.min(...years) + 1}`;
  }
  const ay = academicYear ? { from: Number(academicYear.slice(0, 4)), to: Number(academicYear.slice(5, 9)) } : null;
  const c = new Collector(ay, academicYear);

  const head = `${fileName}\n${(pageLines[0] || []).map((l) => l.text).join('\n').slice(0, 1500)}`;
  const documentScope: ScheduleScope = facultyIn(fileName) || (CZU_PATTERN.test(head) ? 'CZU' : detectFaculty(head) || 'CZU');

  // Číslo přílohy pro každou stránku: značka „Příloha č. N“ v horní části stránky platí do další značky.
  const markerOf = (lines: Line[], p: LayoutPage, topOnly: boolean) => {
    const limit = p.yMin + 0.7 * (p.yMax - p.yMin);
    for (const l of lines) {
      if (topOnly && l.y < limit) continue;
      const m = l.text.match(ANNEX_RE) || l.segs[0]?.text.match(ANNEX_RE);
      if (m) return Number(m[1]);
    }
    return null;
  };
  let markers = pageLines.map((ls, i) => markerOf(ls, pages[i], true));
  if (!markers.some((m) => m != null)) markers = pageLines.map((ls, i) => markerOf(ls, pages[i], false));
  const hasAnnexes = markers.some((m) => m != null);
  const annexOf: Array<number | null> = [];
  let cur: number | null = null;
  for (const m of markers) {
    if (m != null) cur = m;
    annexOf.push(cur);
  }
  const hasAnnex1 = annexOf.includes(1);

  let skipped = 0;
  const combined: CombinedState = { columns: null, sem: null, block: false, other: '', rooms: false };
  pages.forEach((p, i) => {
    const pageNo = i + 1;
    const annex = annexOf[i];
    if (!hasAnnexes) {
      processColumn(pageLines[i], c, pageNo, { scope: documentScope, form: 'all' });
      return;
    }
    if (annex == null || (annex === 2 && hasAnnex1)) {
      skipped += 1;
      return;
    }
    if (annex === 1) {
      const mid = (p.xMin + p.xMax) / 2;
      const leftItems = p.items.filter((it) => it.x < mid);
      const rightItems = p.items.filter((it) => it.x >= mid);
      processColumn(buildLines(leftItems), c, pageNo, { scope: 'CZU', form: 'full_time' });
      processColumn(buildLines(rightItems), c, pageNo, { scope: 'CZU', form: 'full_time' });
      return;
    }
    if (annex === 3) {
      processCombined(pageLines[i], c, pageNo, combined);
      return;
    }
    processColumn(pageLines[i], c, pageNo, { scope: documentScope, form: 'all' });
  });

  // Místnosti na konzultace → location ke konzultacím / blokové výuce dané fakulty a stupně
  if (c.rooms.size) {
    const merged = new Map<string, string>();
    for (const [k, parts] of c.rooms) merged.set(k, mergeRooms(parts));
    for (const d of c.rows) {
      if (!d.colKey || d.location) continue;
      d.location = merged.get(d.colKey) || merged.get(SCOPE_LABELS[d.scope].cs) || null;
    }
  }

  const seen = new Map<string, ExtractedScheduleRow>();
  const rows: ExtractedScheduleRow[] = [];
  for (const d of c.rows) {
    const title = cleanLabel(`${d.base}${d.suffix}`).slice(0, 240);
    if (!isSaneTitle(title) || !isSaneTitle(d.base)) continue;
    const k = buildScheduleFingerprint({ ...d, title });
    const dup = seen.get(k);
    if (dup) {
      dup.location = dup.location || d.location;
      continue;
    }
    const { base: _b, suffix: _s, colKey: _k, ...rest } = d;
    void _b;
    void _s;
    void _k;
    const row: ExtractedScheduleRow = { ...rest, title, key: `${d.page}-${rows.length}`, selected: true };
    seen.set(k, row);
    rows.push(row);
  }
  rows.sort((a, b) => a.start_date.localeCompare(b.start_date) || a.scope.localeCompare(b.scope));

  return {
    academic_year: academicYear,
    document_scope: documentScope,
    source_document: fileName,
    pages: pages.length,
    skipped_pages: skipped,
    layout: hasAnnexes ? 'annex' : 'generic',
    rows: rows.slice(0, 600),
  };
}
