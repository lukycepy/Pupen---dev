/**
 * Vytěžení termínů z PDF harmonogramu akademického roku (ČZU / fakulty).
 * Čistá funkce nad textem stránek – samotná extrakce textu z PDF je v extractScheduleFromPdf.
 */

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
  /** Řádek z anglické přílohy bez českého protějšku. */
  english_only?: boolean;
  page: number;
  raw: string;
};

export type ScheduleExtractResult = {
  academic_year: string | null;
  document_scope: ScheduleScope;
  source_document: string;
  pages: number;
  rows: ExtractedScheduleRow[];
  paired_english: number;
  filtered_english: number;
};

const FACULTY_PATTERNS: Array<[Exclude<ScheduleScope, 'CZU' | 'OTHER'>, RegExp]> = [
  ['FAPPZ', /\b(FAPPZ|FAFNR)\b|agrobiologie|potravin\S* a přírodních zdroj|Agrobiology,? Food and Natural/i],
  ['PEF', /\b(PEF|FEM)\b|provozně\s*ekonomick|Economics and Management/i],
  ['TF', /\b(TF|FE)\b|technick[áé] fakult|Faculty of Engineering/i],
  ['FLD', /\b(FLD|FFWS)\b|lesnick[áé] a dřevařsk|Forestry and Wood/i],
  ['FZP', /\b(FŽP|FZP|FES)\b|životního prostředí|Environmental Sciences/i],
  ['FTZ', /\b(FTZ|FTA)\b|tropického zemědělství|Tropical AgriSciences/i],
  ['IVP', /\b(IVP|IEC)\b|Institut vzdělávání a poradenství|Institute of Education and Communication/i],
];

const CZU_PATTERN = /\b(ČZU|CZU)\b|rektor|celouniverzit|česká zemědělská univerzita|Czech University of Life Sciences|university-wide/i;

export function detectFaculty(text: string): ScheduleScope | null {
  for (const [scope, re] of FACULTY_PATTERNS) if (re.test(text)) return scope;
  return null;
}

export function detectCategory(text: string): ScheduleCategory {
  const t = text.toLowerCase();
  if (/státní\S* závěreč|\bszz\b|státnic|obhajob|state (final )?exam|thesis defen/.test(t)) return 'state_exam';
  if (/promoc|graduation/.test(t)) return 'graduation';
  if (/stipendi|scholarship/.test(t)) return 'scholarship';
  if (/přijímac|přihlášk|admission|application deadline|uchazeč/.test(t)) return 'admission';
  if (/konzultac|consultation|tutorial/.test(t)) return 'consultation';
  if (/zkouš|exam/.test(t)) return 'exam';
  if (/prázdnin|volno|vánoc|svátek|vacation|holiday|break|rektorsk[ýé] den|dean'?s day|rector'?s day|děkansk[ýé] den/.test(t)) return 'holiday';
  if (/výuk|semestr|teaching|lectures|classes|semester|zápis|registration|enrol/.test(t)) return 'teaching';
  if (/uzávěrk|termín odevzd|deadline|nejpozději/.test(t)) return 'deadline';
  return 'other';
}

function detectStudyForm(text: string): StudyForm | null {
  if (/kombinovan|combined|part-time|distance/i.test(text)) return 'combined';
  if (/prezenční|full-time|full time/i.test(text)) return 'full_time';
  return null;
}

const CZECH_CHARS = /[ěščřžýáíéůúťďňĚŠČŘŽÝÁÍÉŮÚŤĎŇ]/;
const EN_WORDS = /\b(semester|exam(?:ination)?s?|period|teaching|holidays?|week|registration|graduation|deadline|enrol\w*|lectures|classes|academic|beginning|end of|submission|winter|summer)\b/i;

function isEnglishLine(text: string) {
  return !CZECH_CHARS.test(text) && EN_WORDS.test(text);
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
};

type DateHit = { start: string; end: string | null; index: number; length: number };

const SEP = String.raw`\s*[.\/]\s*`;
const RANGE_RE = new RegExp(
  String.raw`(\d{1,2})${SEP}(\d{1,2})(?:${SEP})?(\d{4})?\s*(?:[-–—]|až|do|to|until)\s*(\d{1,2})${SEP}(\d{1,2})(?:${SEP})?(\d{4})?`,
  'gi',
);
const SINGLE_RE = new RegExp(String.raw`(\d{1,2})${SEP}(\d{1,2})${SEP}(\d{4})`, 'g');

/** Najde datum / rozsah v řádku. Rok chybějící v počátku rozsahu odvodí z konce nebo z akademického roku. */
export function findDates(line: string, year: { from: number; to: number } | null): DateHit[] {
  const hits: DateHit[] = [];
  const used: Array<[number, number]> = [];
  const yearFor = (m: number) => (year ? (m >= 8 ? year.from : year.to) : null);
  for (const m of line.matchAll(RANGE_RE)) {
    const [d1, m1, y1raw, d2, m2, y2raw] = [m[1], m[2], m[3], m[4], m[5], m[6]].map((v) => (v ? Number(v) : NaN));
    let y2 = Number.isFinite(y2raw) ? y2raw : Number.isFinite(y1raw) ? y1raw : yearFor(m2);
    if (!y2) continue;
    let y1 = Number.isFinite(y1raw) ? y1raw : m1 > m2 ? y2 - 1 : y2;
    if (!Number.isFinite(y2raw) && Number.isFinite(y1raw) && m2 < m1) y2 = y1 + 1;
    const start = iso(y1, m1, d1);
    const end = iso(y2, m2, d2);
    if (!start || !end || end < start) continue;
    hits.push({ start, end: end === start ? null : end, index: m.index ?? 0, length: m[0].length });
    used.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  }
  for (const m of line.matchAll(SINGLE_RE)) {
    const at = m.index ?? 0;
    if (used.some(([a, b]) => at >= a && at < b)) continue;
    const start = iso(Number(m[3]), Number(m[2]), Number(m[1]));
    if (start) hits.push({ start, end: null, index: at, length: m[0].length });
  }
  // Zkrácené datum bez roku (např. „22. 9.“) jen pokud známe akademický rok a nic jiného nenašlo.
  if (!hits.length && year) {
    const short = line.match(/(?:^|\s)(\d{1,2})\.\s*(\d{1,2})\.(?!\s*\d)/);
    if (short) {
      const mo = Number(short[2]);
      const y = yearFor(mo);
      const start = y ? iso(y, mo, Number(short[1])) : null;
      if (start) hits.push({ start, end: null, index: short.index ?? 0, length: short[0].length });
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

function cleanTitle(s: string) {
  return s
    .replace(/\b(od|from|do|to|až|dne|on|v termínu)\s*$/i, '')
    .replace(/^[\s\-–—:;,.()•·*|]+|[\s\-–—:;,(•·*|]+$/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function detectAcademicYear(text: string) {
  for (const m of text.matchAll(/(20\d{2})\s*[/–-]\s*(20\d{2}|\d{2})\b/g)) {
    const a = Number(m[1]);
    const bRaw = m[2];
    const b = bRaw.length === 2 ? Math.floor(a / 100) * 100 + Number(bRaw) : Number(bRaw);
    if (b === a + 1) return `${a}/${b}`;
  }
  return null;
}

function documentScope(fileName: string, firstPage: string): ScheduleScope {
  const head = `${fileName}\n${firstPage.slice(0, 1500)}`;
  const faculty = detectFaculty(fileName) || (/(děkan|dean)/i.test(head) ? detectFaculty(head) : null);
  if (faculty) return faculty;
  if (CZU_PATTERN.test(head)) return 'CZU';
  return detectFaculty(head) || 'CZU';
}

const SECTION_RE = /^(příloha|annex|appendix|attachment)\b|academic calendar|harmonogram/i;

export function parseScheduleText(pages: string[], fileName: string): ScheduleExtractResult {
  const all = pages.join('\n');
  const academicYear = detectAcademicYear(all) || detectAcademicYear(fileName);
  const yr = academicYear ? { from: Number(academicYear.slice(0, 4)), to: Number(academicYear.slice(5, 9)) } : null;
  const docScope = documentScope(fileName, pages[0] || '');

  const rows: ExtractedScheduleRow[] = [];
  let sectionScope: ScheduleScope = docScope;
  let sectionForm: StudyForm = 'all';
  let sectionEnglish = false;
  let pendingLabel = '';

  pages.forEach((pageText, pi) => {
    const lines = pageText
      .split(/\n+/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    for (const line of lines) {
      const dates = findDates(line, yr);
      if (!dates.length) {
        // Hlavička sekce / přílohy mění kontext následujících řádků.
        if (SECTION_RE.test(line) || line.length < 90) {
          const fac = detectFaculty(line);
          if (SECTION_RE.test(line)) {
            sectionEnglish = /academic calendar|annex|appendix|attachment/i.test(line) || isEnglishLine(line);
            sectionForm = detectStudyForm(line) ?? 'all';
            if (!fac && /celouniverzit|ČZU|CZU|university/i.test(line)) sectionScope = 'CZU';
          } else {
            const form = detectStudyForm(line);
            if (form && line.length < 70) sectionForm = form;
          }
          if (fac && line.length < 120) sectionScope = fac;
        }
        if (line.length <= 160 && /[a-zá-ž]{3,}/i.test(line)) pendingLabel = line;
        continue;
      }

      // Text řádku bez dat = název události
      let rest = line;
      for (const d of [...dates].reverse()) rest = rest.slice(0, d.index) + ' ' + rest.slice(d.index + d.length);
      let title = cleanTitle(rest);
      if (title.length < 3 && pendingLabel) title = cleanTitle(pendingLabel);
      if (title.length < 3) continue;
      pendingLabel = '';

      const scope = detectFaculty(line) ?? sectionScope;
      const form = detectStudyForm(line) ?? (detectCategory(title) === 'consultation' ? 'combined' : sectionForm);
      const english = sectionEnglish || isEnglishLine(title);
      // Více dat na jednom řádku (např. více termínů promocí) → samostatné položky.
      const list = dates.length > 4 ? dates.slice(0, 4) : dates;
      for (const d of list) {
        rows.push({
          key: `${pi}-${rows.length}`,
          selected: true,
          title: title.slice(0, 240),
          title_en: null,
          start_date: d.start,
          end_date: d.end,
          category: detectCategory(`${title} ${pendingLabel}`),
          scope,
          study_form: form,
          academic_year: academicYear,
          english_only: english || undefined,
          page: pi + 1,
          raw: line.slice(0, 400),
        });
      }
    }
  });

  // Duplicity (stejný název, data, působnost, forma)
  const seen = new Set<string>();
  const unique = rows.filter((r) => {
    const k = `${r.title.toLowerCase()}|${r.start_date}|${r.end_date}|${r.scope}|${r.study_form}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // Spárování anglické přílohy s českými řádky podle data + působnosti.
  const czech = unique.filter((r) => !r.english_only);
  let paired = 0;
  let filtered = 0;
  const out: ExtractedScheduleRow[] = [];
  for (const r of unique) {
    if (!r.english_only) {
      out.push(r);
      continue;
    }
    const match = czech.find(
      (c) => !c.title_en && c.start_date === r.start_date && c.end_date === r.end_date && c.scope === r.scope && (c.study_form === r.study_form || r.study_form === 'all'),
    );
    if (match) {
      match.title_en = r.title;
      paired += 1;
    } else if (czech.length) {
      // Anglický řádek bez protějšku – ponecháme v náhledu, ale neoznačený k uložení.
      out.push({ ...r, selected: false, title_en: r.title });
      filtered += 1;
    } else {
      // Dokument je jen anglicky → použijeme řádky normálně.
      out.push({ ...r, title_en: r.title, english_only: undefined });
    }
  }

  out.sort((a, b) => a.start_date.localeCompare(b.start_date) || a.scope.localeCompare(b.scope));
  return {
    academic_year: academicYear,
    document_scope: docScope,
    source_document: fileName,
    pages: pages.length,
    rows: out.slice(0, 500),
    paired_english: paired,
    filtered_english: filtered,
  };
}
