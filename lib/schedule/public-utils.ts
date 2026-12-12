// Pomocné funkce pro veřejnou stránku /harmonogram: data (Europe/Prague), stav termínu, ICS export a chytré vyhledávání.

export type ScheduleItem = {
  id: string;
  title: string;
  title_en?: string | null;
  category?: string | null;
  start_date: string;
  end_date?: string | null;
  scope?: string | null;
  study_form?: string | null;
  academic_year?: string | null;
  source_document?: string | null;
  description?: string | null;
  location?: string | null;
  description_en?: string | null;
};

/** Dnešní datum ve tvaru YYYY-MM-DD v časovém pásmu Europe/Prague. */
export function todayPrague(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export const dayKey = (d: string) => String(d || '').slice(0, 10);
export const endKey = (it: ScheduleItem) => dayKey(it.end_date || it.start_date);

const toUtc = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
};
export const daysBetween = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / 86400000);

export const keyFromParts = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export const addDays = (key: string, n: number) => {
  const t = new Date(toUtc(key) + n * 86400000);
  return keyFromParts(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
};

export type ScheduleStatus = { kind: 'ongoing' | 'today' | 'upcoming' | 'past'; days: number };

export function getStatus(it: ScheduleItem, today: string): ScheduleStatus {
  const start = dayKey(it.start_date);
  const end = endKey(it);
  if (end < today) return { kind: 'past', days: daysBetween(end, today) };
  if (start === today) return { kind: 'today', days: 0 };
  if (start < today) return { kind: 'ongoing', days: daysBetween(today, end) };
  return { kind: 'upcoming', days: daysBetween(today, start) };
}

export const coversDay = (it: ScheduleItem, key: string) => dayKey(it.start_date) <= key && key <= endKey(it);

// ---------------------------------------------------------------- ICS

const icsEscape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** Zalomí řádek ICS na max. 75 oktetů (RFC 5545). */
const icsFold = (line: string) => {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    const limit = out.length === 0 ? 75 : 74;
    if (enc.encode(cur + ch).length > limit) {
      out.push(cur);
      cur = ch;
    } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
};

export function buildIcs(it: ScheduleItem, opts: { title: string; description?: string; url?: string }): string {
  const start = dayKey(it.start_date).replace(/-/g, '');
  const endExclusive = addDays(endKey(it), 1).replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Pupen//Harmonogram//CS',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:schedule-${it.id}@pupen.org`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${endExclusive}`,
    `SUMMARY:${icsEscape(opts.title)}`,
    ...(it.location?.trim() ? [`LOCATION:${icsEscape(it.location.trim())}`] : []),
    ...(opts.description ? [`DESCRIPTION:${icsEscape(opts.description)}`] : []),
    ...(opts.url ? [`URL:${opts.url}`] : []),
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

export function downloadIcs(filenameBase: string, content: string) {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${normalize(filenameBase).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'termin'}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------- Vyhledávání

export const normalize = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Studentská synonyma a klíčová slova (normalizovaná, bez diakritiky). */
const SYNONYM_GROUPS: string[][] = [
  ['statnice', 'statni zkousky', 'statni zkouska', 'statni zaverecne zkousky', 'szz', 'state exam', 'state exams'],
  ['zkousky', 'zkouskove', 'zkouskove obdobi', 'zkouska', 'exam', 'exams', 'examination period'],
  ['prazdniny', 'volno', 'vanocni', 'vanoce', 'rektorsky den', 'rektorske volno', 'dekansky den', 'svatek', 'holiday', 'holidays', 'break'],
  ['dod', 'den otevrenych dveri', 'open day', 'open days'],
  ['prijimacky', 'prijimaci rizeni', 'prijimaci zkousky', 'prihlasky', 'admission', 'admissions'],
  ['stipko', 'stipendium', 'stipendia', 'scholarship', 'scholarships'],
  ['zapis', 'rozvrh', 'volitelne predmety', 'zapis predmetu', 'registrace predmetu', 'timetable', 'enrolment', 'enrollment'],
  ['imatra', 'imatrikulace', 'matriculation'],
  ['promoce', 'graduation', 'absolventi'],
  ['vyuka', 'semestr', 'zimni semestr', 'letni semestr', 'teaching', 'semester'],
];

export function levenshtein(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

const allowedTypos = (len: number) => (len > 7 ? 2 : len > 4 ? 1 : 0);

/** Slovo `word` odpovídá dotazu `tok` (přesně, prefixem, nebo s drobným překlepem). */
function wordMatches(tok: string, word: string): boolean {
  if (word.startsWith(tok) || (tok.length >= 4 && word.includes(tok))) return true;
  const k = allowedTypos(tok.length);
  if (!k) return false;
  if (levenshtein(tok, word, k) <= k) return true;
  // překlep v rámci prefixu delšího slova (např. "zkousk" vs. "zkouskove")
  if (word.length > tok.length) return levenshtein(tok, word.slice(0, tok.length), k) <= k;
  return false;
}

function expandToken(tok: string): string[] {
  const alts = new Set<string>([tok]);
  for (const group of SYNONYM_GROUPS) {
    const hit = group.some((term) => {
      if (term === tok) return true;
      if (!term.includes(' ')) return wordMatches(tok, term) && (tok.length >= 3 || term === tok);
      return false;
    });
    if (hit) group.forEach((t) => alts.add(t));
  }
  return Array.from(alts);
}

export type SearchMatcher = (haystack: string) => boolean;

/** Připraví matcher pro dotaz; haystack je libovolný text (normalizuje se uvnitř). */
export function createMatcher(query: string): SearchMatcher | null {
  const q = normalize(query);
  if (!q) return null;
  // celé frázové synonymum (např. "den otevrenych dveri")
  const phraseAlts = SYNONYM_GROUPS.filter((g) => g.includes(q)).flat();
  const tokens = q.split(' ').filter(Boolean).map(expandToken);
  return (raw: string) => {
    const hay = normalize(raw);
    if (hay.includes(q)) return true;
    if (phraseAlts.some((p) => hay.includes(p))) return true;
    const words = hay.split(/[^a-z0-9]+/).filter(Boolean);
    return tokens.every((alts) =>
      alts.some((alt) => (alt.includes(' ') ? hay.includes(alt) : words.some((w) => wordMatches(alt, w)))),
    );
  };
}
