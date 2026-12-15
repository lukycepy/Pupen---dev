/**
 * Modul Kalendář: sdílené konstanty, typy a čisté funkce (server, klient, testy). Bez přístupu k DB.
 *
 * Časy: neceldenní položky se ukládají jako timestamptz (`starts_at` / `ends_at`), celodenní jako datum
 * (`start_date` / `end_date`, včetně posledního dne), takže se u nich nikdy nezobrazí 00:00–23:59 (CAL-027).
 * Vše se zobrazuje a zadává v Europe/Prague s korektním letním/zimním časem (CAL-028).
 */

export const CALENDAR_MODULE = 'calendar' as const;
export const CALENDAR_TZ = 'Europe/Prague';
/** Privátní bucket se zdrojovými PDF a .ics importů (migrace 013). */
export const CALENDAR_SOURCES_BUCKET = 'calendar-sources';

/** Typ položky (CAL-005, CAL-018). `holiday` = státní svátky a prázdniny. */
export const CALENDAR_CATEGORIES = ['event', 'meeting', 'academic', 'deadline', 'pr', 'holiday'] as const;
export type CalendarCategory = (typeof CALENDAR_CATEGORIES)[number];

/** Působnost (CAL-003). */
export const CALENDAR_SCOPES = ['pupen', 'fappz', 'czu'] as const;
export type CalendarScope = (typeof CALENDAR_SCOPES)[number];

/** Komu je položka určená (CAL-015). `internal` vidí jen správci modulu (výbor). */
export const CALENDAR_AUDIENCES = ['public', 'members', 'internal'] as const;
export type CalendarAudience = (typeof CALENDAR_AUDIENCES)[number];

/** Zodpovědný tým, podle něj barva v kalendáři (CAL-016). */
export const CALENDAR_TEAMS = ['leadership', 'pr', 'production', 'it', 'finance', 'education'] as const;
export type CalendarTeam = (typeof CALENDAR_TEAMS)[number];

export const CALENDAR_VIEWS = ['month', 'week', 'agenda'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

/**
 * Známé místnosti a lokality (CAL-004, CAL-034). `aliases` jsou normalizované tvary (malá písmena, bez mezer
 * a diakritiky), které se v PDF harmonogramech a v rychlém zadání mapují na klíč místnosti.
 */
export const CALENDAR_ROOMS = [
  { key: 'A341', label: 'A341', aliases: ['a341'] },
  { key: 'A237', label: 'A237', aliases: ['a237'] },
  { key: 'KLUB_B', label: 'Klub B', aliases: ['klubb'] },
  { key: 'AULA', label: 'Aula ČZU', aliases: ['aula', 'aulaczu'] },
  { key: 'ONLINE', label: 'Online', aliases: ['online', 'zoom', 'msteams', 'teams', 'googlemeet', 'meet'] },
] as const;
export type CalendarRoomKey = (typeof CALENDAR_ROOMS)[number]['key'];
export const CALENDAR_ROOM_KEYS = CALENDAR_ROOMS.map((r) => r.key) as unknown as readonly [CalendarRoomKey, ...CalendarRoomKey[]];

/** Barvy týmů a kategorií: každá třída má dark: protějšek. */
export const TEAM_COLOR_CLASSES: Record<CalendarTeam, string> = {
  leadership: 'border-green-600 bg-green-50 text-green-900 dark:border-green-500 dark:bg-green-950 dark:text-green-100',
  pr: 'border-pink-600 bg-pink-50 text-pink-900 dark:border-pink-400 dark:bg-pink-950 dark:text-pink-100',
  production: 'border-amber-600 bg-amber-50 text-amber-900 dark:border-amber-400 dark:bg-amber-950 dark:text-amber-100',
  it: 'border-sky-600 bg-sky-50 text-sky-900 dark:border-sky-400 dark:bg-sky-950 dark:text-sky-100',
  finance: 'border-violet-600 bg-violet-50 text-violet-900 dark:border-violet-400 dark:bg-violet-950 dark:text-violet-100',
  education: 'border-teal-600 bg-teal-50 text-teal-900 dark:border-teal-400 dark:bg-teal-950 dark:text-teal-100',
};
export const CATEGORY_COLOR_CLASSES: Record<CalendarCategory, string> = {
  event: 'border-green-600 bg-green-600 text-white dark:border-green-500 dark:bg-green-500 dark:text-black',
  meeting: 'border-black bg-white text-black dark:border-white dark:bg-black dark:text-white',
  academic: 'border-stone-400 bg-stone-100 text-stone-800 dark:border-stone-500 dark:bg-stone-900 dark:text-stone-100',
  deadline: 'border-red-600 bg-red-50 text-red-800 dark:border-red-400 dark:bg-red-950 dark:text-red-100',
  pr: 'border-pink-600 bg-pink-50 text-pink-900 dark:border-pink-400 dark:bg-pink-950 dark:text-pink-100',
  holiday: 'border-amber-500 bg-amber-50 text-amber-900 dark:border-amber-400 dark:bg-amber-950 dark:text-amber-100',
};

export type CalendarEntry = {
  id: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  category: CalendarCategory;
  scope: CalendarScope;
  audience: CalendarAudience;
  team: CalendarTeam | null;
  location: string;
  room_key: CalendarRoomKey | null;
  all_day: boolean;
  starts_at: string | null;
  ends_at: string | null;
  start_date: string | null;
  end_date: string | null;
  is_tentative: boolean;
  is_background: boolean;
  tags: string[];
  url: string | null;
  import_id: string | null;
  has_source_file: boolean;
  source_page: number | null;
  created_at: string;
  updated_at: string;
};

export const CALENDAR_ENTRY_COLUMNS =
  'id, title_cs, title_en, description_cs, description_en, category, scope, audience, team, location, room_key, all_day, starts_at, ends_at, start_date, end_date, is_tentative, is_background, tags, url, import_id, has_source_file, source_page, created_at, updated_at';

/** Zdrojový soubor importu (PDF / .ics) přes kontrolu oprávnění a podepsaný odkaz (CAL-026). */
export function calendarSourcePath(importId: string): string {
  return `/api/calendar/sources/${importId}`;
}

export type CalendarImportKind = 'pdf' | 'ics' | 'text';
export type CalendarImport = {
  id: string;
  kind: CalendarImportKind;
  source_label: string;
  file_name: string | null;
  file_sha256: string | null;
  file_path: string | null;
  entries_count: number;
  created_by_email: string | null;
  created_at: string;
  rolled_back_at: string | null;
  superseded_by: string | null;
};
export const CALENDAR_IMPORT_COLUMNS = 'id, kind, source_label, file_name, file_sha256, file_path, entries_count, created_by_email, created_at, rolled_back_at, superseded_by';

/**
 * Jednotný tvar položky pro zobrazení: vlastní položky kalendáře i akce z modulu Akce (vrstva, jen ke čtení).
 * `startDay` / `endDay` jsou pražská data YYYY-MM-DD (včetně), `startTime` / `endTime` HH:MM nebo null u celodenních.
 */
export type CalendarItem = {
  key: string;
  source: 'calendar' | 'event';
  id: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  category: CalendarCategory;
  scope: CalendarScope;
  audience: CalendarAudience;
  team: CalendarTeam | null;
  location: string;
  room_key: CalendarRoomKey | null;
  all_day: boolean;
  startDay: string;
  endDay: string;
  startTime: string | null;
  endTime: string | null;
  /** ISO začátek pro řazení. */
  sortKey: string;
  is_tentative: boolean;
  is_background: boolean;
  tags: string[];
  url: string | null;
  source_url: string | null;
  source_page: number | null;
};

// ---------------------------------------------------------------------------
// Časová zóna Europe/Prague
// ---------------------------------------------------------------------------
const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: CALENDAR_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function pragueParts(date: Date) {
  const map: Record<string, string> = {};
  for (const p of partsFormatter.formatToParts(date)) map[p.type] = p.value;
  return { y: Number(map.year), m: Number(map.month), d: Number(map.day), h: Number(map.hour), min: Number(map.minute), s: Number(map.second) };
}

/** Pražské datum a čas okamžiku: { day: 'YYYY-MM-DD', time: 'HH:MM' }. */
export function toPragueDayTime(iso: string | Date): { day: string; time: string } {
  const p = pragueParts(typeof iso === 'string' ? new Date(iso) : iso);
  return { day: `${p.y}-${pad(p.m)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.min)}` };
}

/** Pražský místní čas → ISO (UTC). Správně i přes přechod letního/zimního času. */
export function pragueToIso(day: string, time: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  const wanted = Date.UTC(y, m - 1, d, h, min);
  let guess = wanted;
  for (let i = 0; i < 3; i += 1) {
    const p = pragueParts(new Date(guess));
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
    const diff = wanted - shown;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess).toISOString();
}

export function todayPrague(now = new Date()): string {
  return toPragueDayTime(now).day;
}

export function pad(n: number) {
  return String(n).padStart(2, '0');
}

export function isValidDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isValidTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

/** Posun data o n dní (kalendářně, bez vlivu časové zóny). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + n));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** 0 = pondělí … 6 = neděle. */
export function weekdayIndex(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export function startOfWeek(day: string): string {
  return addDays(day, -weekdayIndex(day));
}

/** Dny měsíční mřížky (celé týdny od pondělí). `month` = 'YYYY-MM'. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const start = startOfWeek(first);
  const [y, m] = month.split('-').map(Number);
  const last = addDays(`${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-01`, -1);
  const end = addDays(startOfWeek(last), 6);
  const days: string[] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

export function isValidMonth(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

// ---------------------------------------------------------------------------
// Normalizace
// ---------------------------------------------------------------------------
export function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** Přiřadí text místnosti ke známé místnosti (CAL-034), jinak null. */
export function matchRoom(text: string): CalendarRoomKey | null {
  const compact = foldText(text).replace(/[^a-z0-9]/g, '');
  if (!compact) return null;
  for (const room of CALENDAR_ROOMS) {
    if ((room.aliases as readonly string[]).some((alias) => compact === alias || compact.includes(alias))) return room.key;
  }
  return null;
}

export function roomLabel(key: CalendarRoomKey | null): string {
  return CALENDAR_ROOMS.find((r) => r.key === key)?.label ?? '';
}

export function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out = new Set<string>();
  for (const t of tags) {
    if (typeof t !== 'string') continue;
    const tag = t.trim().toLowerCase().replace(/^#/, '').slice(0, 40);
    if (tag) out.add(tag);
    if (out.size >= 10) break;
  }
  return [...out];
}

export function normalizeEntry(row: Record<string, unknown>): CalendarEntry {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const strOrNull = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
  return {
    id: str(row.id),
    title_cs: str(row.title_cs),
    title_en: str(row.title_en),
    description_cs: str(row.description_cs),
    description_en: str(row.description_en),
    category: oneOf(CALENDAR_CATEGORIES, row.category, 'event'),
    scope: oneOf(CALENDAR_SCOPES, row.scope, 'pupen'),
    audience: oneOf(CALENDAR_AUDIENCES, row.audience, 'public'),
    team: CALENDAR_TEAMS.includes(row.team as CalendarTeam) ? (row.team as CalendarTeam) : null,
    location: str(row.location),
    room_key: CALENDAR_ROOM_KEYS.includes(row.room_key as CalendarRoomKey) ? (row.room_key as CalendarRoomKey) : null,
    all_day: row.all_day === true,
    starts_at: strOrNull(row.starts_at),
    ends_at: strOrNull(row.ends_at),
    start_date: strOrNull(row.start_date),
    end_date: strOrNull(row.end_date),
    is_tentative: row.is_tentative === true,
    is_background: row.is_background === true,
    tags: normalizeTags(row.tags),
    url: strOrNull(row.url),
    import_id: strOrNull(row.import_id),
    has_source_file: row.has_source_file === true,
    source_page: typeof row.source_page === 'number' ? row.source_page : null,
    created_at: str(row.created_at),
    updated_at: str(row.updated_at),
  };
}

/** Položka kalendáře → jednotný tvar pro zobrazení. */
export function entryToItem(entry: CalendarEntry): CalendarItem | null {
  let startDay: string;
  let endDay: string;
  let startTime: string | null = null;
  let endTime: string | null = null;
  let sortKey: string;
  if (entry.all_day) {
    if (!entry.start_date) return null;
    startDay = entry.start_date;
    endDay = entry.end_date && entry.end_date >= entry.start_date ? entry.end_date : entry.start_date;
    sortKey = pragueToIso(startDay, '00:00');
  } else {
    if (!entry.starts_at) return null;
    const start = toPragueDayTime(entry.starts_at);
    startDay = start.day;
    startTime = start.time;
    sortKey = entry.starts_at;
    if (entry.ends_at) {
      const end = toPragueDayTime(entry.ends_at);
      endDay = end.day < startDay ? startDay : end.day;
      endTime = end.time;
    } else {
      endDay = startDay;
    }
  }
  return {
    key: `c:${entry.id}`,
    source: 'calendar',
    id: entry.id,
    title_cs: entry.title_cs,
    title_en: entry.title_en,
    description_cs: entry.description_cs,
    description_en: entry.description_en,
    category: entry.category,
    scope: entry.scope,
    audience: entry.audience,
    team: entry.team,
    location: entry.location || roomLabel(entry.room_key),
    room_key: entry.room_key,
    all_day: entry.all_day,
    startDay,
    endDay,
    startTime,
    endTime,
    sortKey,
    is_tentative: entry.is_tentative,
    is_background: entry.is_background,
    tags: entry.tags,
    url: entry.url,
    source_url: entry.has_source_file && entry.import_id ? calendarSourcePath(entry.import_id) : null,
    source_page: entry.source_page,
  };
}

/** Akce z modulu Akce jako vrstva kalendáře (jen ke čtení, odkaz na detail akce). */
export function eventToItem(
  event: { id: string; slug: string; title_cs: string; title_en: string; description_cs: string; description_en: string; location_name: string | null; starts_at: string; ends_at: string | null; visibility: string },
  lang: string,
): CalendarItem {
  const start = toPragueDayTime(event.starts_at);
  const end = event.ends_at ? toPragueDayTime(event.ends_at) : null;
  const location = event.location_name ?? '';
  return {
    key: `e:${event.id}`,
    source: 'event',
    id: event.id,
    title_cs: event.title_cs,
    title_en: event.title_en,
    description_cs: event.description_cs.slice(0, 600),
    description_en: event.description_en.slice(0, 600),
    category: 'event',
    scope: 'pupen',
    audience: event.visibility === 'members_only' ? 'members' : 'public',
    team: null,
    location,
    room_key: matchRoom(location),
    all_day: false,
    startDay: start.day,
    endDay: end && end.day > start.day ? end.day : start.day,
    startTime: start.time,
    endTime: end?.time ?? null,
    sortKey: event.starts_at,
    is_tentative: false,
    is_background: false,
    tags: [],
    url: `/${lang}/akce/${event.slug}`,
    source_url: null,
    source_page: null,
  };
}

export function sortItems(items: CalendarItem[]): CalendarItem[] {
  return [...items].sort((a, b) => (a.startDay === b.startDay ? (a.all_day === b.all_day ? a.sortKey.localeCompare(b.sortKey) : a.all_day ? -1 : 1) : a.startDay.localeCompare(b.startDay)));
}

export function itemCoversDay(item: CalendarItem, day: string): boolean {
  return item.startDay <= day && item.endDay >= day;
}

// ---------------------------------------------------------------------------
// Filtry (CAL-002/003/004/005/030/040/041)
// ---------------------------------------------------------------------------
export type CalendarFilters = {
  q: string;
  categories: CalendarCategory[];
  scopes: CalendarScope[];
  rooms: CalendarRoomKey[];
  tags: string[];
  archive: boolean;
};

export const EMPTY_FILTERS: CalendarFilters = { q: '', categories: [], scopes: [], rooms: [], tags: [], archive: false };

function listParam<T extends string>(value: string | null | undefined, allowed: readonly T[]): T[] {
  if (!value) return [];
  return [...new Set(value.split(',').map((v) => v.trim()).filter((v): v is T => allowed.includes(v as T)))];
}

/** Filtry ze sdílitelné URL (CAL-030): ?q=&kat=&pusobnost=&mistnost=&stitek=&archiv=1 */
export function filtersFromParams(get: (key: string) => string | null | undefined): CalendarFilters {
  const tagParam = get('stitek');
  return {
    q: (get('q') ?? '').slice(0, 100),
    categories: listParam(get('kat'), CALENDAR_CATEGORIES),
    scopes: listParam(get('pusobnost'), CALENDAR_SCOPES),
    rooms: listParam(get('mistnost'), CALENDAR_ROOM_KEYS),
    tags: tagParam ? normalizeTags(tagParam.split(',')) : [],
    archive: get('archiv') === '1',
  };
}

export function filtersToParams(filters: CalendarFilters, extra: Record<string, string | null> = {}): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.categories.length) params.set('kat', filters.categories.join(','));
  if (filters.scopes.length) params.set('pusobnost', filters.scopes.join(','));
  if (filters.rooms.length) params.set('mistnost', filters.rooms.join(','));
  if (filters.tags.length) params.set('stitek', filters.tags.join(','));
  if (filters.archive) params.set('archiv', '1');
  for (const [k, v] of Object.entries(extra)) if (v) params.set(k, v);
  return params;
}

export function applyFilters(items: CalendarItem[], filters: CalendarFilters, today: string): CalendarItem[] {
  const needle = foldText(filters.q.trim());
  return items.filter((item) => {
    if (!filters.archive && item.endDay < today) return false;
    if (filters.categories.length && !filters.categories.includes(item.category)) return false;
    if (filters.scopes.length && !filters.scopes.includes(item.scope)) return false;
    if (filters.rooms.length && (!item.room_key || !filters.rooms.includes(item.room_key))) return false;
    if (filters.tags.length && !filters.tags.some((t) => item.tags.includes(t))) return false;
    if (needle) {
      const haystack = foldText([item.title_cs, item.title_en, item.description_cs, item.description_en, item.location, item.tags.join(' ')].join(' '));
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });
}

// ---------------------------------------------------------------------------
// Kolize (CAL-013) a kontrola rozumnosti (CAL-043)
// ---------------------------------------------------------------------------
function interval(item: CalendarItem): [number, number] {
  const start = Date.parse(item.all_day ? pragueToIso(item.startDay, '00:00') : item.sortKey);
  const endIso = item.all_day
    ? pragueToIso(addDays(item.endDay, 1), '00:00')
    : item.endTime
      ? pragueToIso(item.endDay, item.endTime)
      : new Date(start + 60 * 60 * 1000).toISOString();
  return [start, Math.max(Date.parse(endIso), start + 1)];
}

export type CalendarCollision = { a: string; b: string; reason: 'room' | 'time' };

/**
 * Dvojice položek, které se překrývají ve stejné místnosti, nebo dvě akce/schůze Pupenu ve stejný čas.
 * Položky na pozadí (akademický rok) a celodenní termíny se do kolizí „ve stejný čas“ nepočítají.
 */
export function findCollisions(items: CalendarItem[]): CalendarCollision[] {
  const relevant = items.filter((i) => !i.is_background && i.category !== 'holiday');
  const spans = relevant.map((i) => ({ item: i, span: interval(i) })).sort((x, y) => x.span[0] - y.span[0]);
  const out: CalendarCollision[] = [];
  for (let i = 0; i < spans.length; i += 1) {
    for (let j = i + 1; j < spans.length && spans[j].span[0] < spans[i].span[1]; j += 1) {
      const a = spans[i].item;
      const b = spans[j].item;
      if (a.room_key && a.room_key !== 'ONLINE' && a.room_key === b.room_key) out.push({ a: a.key, b: b.key, reason: 'room' });
      else if (!a.all_day && !b.all_day && a.scope === 'pupen' && b.scope === 'pupen' && ['event', 'meeting'].includes(a.category) && ['event', 'meeting'].includes(b.category))
        out.push({ a: a.key, b: b.key, reason: 'time' });
    }
  }
  return out;
}

export type DateWarning = 'year_out_of_range' | 'in_past' | 'end_before_start' | 'too_long';

/** Varování k vytěženému nebo zadanému termínu (CAL-043). */
export function dateWarnings(startDay: string, endDay: string, today: string): DateWarning[] {
  const out: DateWarning[] = [];
  const year = Number(startDay.slice(0, 4));
  const current = Number(today.slice(0, 4));
  if (year < current - 1 || year > current + 3) out.push('year_out_of_range');
  if (endDay < startDay) out.push('end_before_start');
  else if (daysBetween(startDay, endDay) > 200) out.push('too_long');
  if (endDay < today) out.push('in_past');
  return out;
}

/** Klíč pro ochranu proti duplicitám (CAL-007): normalizovaný název + začátek + působnost. */
export function dedupeKey(title: string, startDay: string, startTime: string | null, scope: CalendarScope): string {
  const name = foldText(title).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120);
  return `${scope}|${startDay}|${startTime ?? 'all'}|${name}`;
}

// ---------------------------------------------------------------------------
// Návrh položky (rychlé zadání, import): pražské místní hodnoty
// ---------------------------------------------------------------------------
export type CalendarDraft = {
  title: string;
  startDay: string;
  endDay: string;
  startTime: string | null;
  endTime: string | null;
  category: CalendarCategory;
  scope: CalendarScope;
  room_key: CalendarRoomKey | null;
  location: string;
  is_tentative: boolean;
  is_background: boolean;
  source_page: number | null;
  source_text: string;
  external_uid: string | null;
};

/** Návrh → sloupce DB (časy v UTC, celodenní jako data). */
export function draftToColumns(draft: Pick<CalendarDraft, 'startDay' | 'endDay' | 'startTime' | 'endTime'>) {
  const allDay = !draft.startTime;
  if (allDay) {
    return { all_day: true, start_date: draft.startDay, end_date: draft.endDay >= draft.startDay ? draft.endDay : draft.startDay, starts_at: null, ends_at: null };
  }
  const startsAt = pragueToIso(draft.startDay, draft.startTime as string);
  let endsAt: string | null = null;
  if (draft.endTime) endsAt = pragueToIso(draft.endDay >= draft.startDay ? draft.endDay : draft.startDay, draft.endTime);
  else if (draft.endDay > draft.startDay) endsAt = pragueToIso(draft.endDay, '23:59');
  if (endsAt && endsAt < startsAt) endsAt = null;
  return { all_day: false, start_date: null, end_date: null, starts_at: startsAt, ends_at: endsAt };
}

export function itemTitle(item: Pick<CalendarItem, 'title_cs' | 'title_en'>, lang: string): string {
  return lang === 'en' && item.title_en.trim() ? item.title_en : item.title_cs;
}

export function itemDescription(item: Pick<CalendarItem, 'description_cs' | 'description_en'>, lang: string): string {
  return lang === 'en' && item.description_en.trim() ? item.description_en : item.description_cs;
}

/** Formát dne pro UI (pražské datum, bez časové zóny prohlížeče). */
export function formatDay(day: string, lang: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }): string {
  const [y, m, d] = day.split('-').map(Number);
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'cs-CZ', { timeZone: 'UTC', ...opts }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return day;
  }
}

/** Čitelný rozsah položky, např. „12.–16. 1. 2027“ nebo „12. 1. 2027 18:00–20:00“. */
export function formatItemRange(item: Pick<CalendarItem, 'startDay' | 'endDay' | 'startTime' | 'endTime' | 'all_day'>, lang: string): string {
  const day = (d: string) => formatDay(d, lang, { day: 'numeric', month: 'numeric', year: 'numeric' });
  if (item.all_day || !item.startTime) {
    return item.endDay !== item.startDay ? `${day(item.startDay)} – ${day(item.endDay)}` : day(item.startDay);
  }
  if (item.endDay !== item.startDay) return `${day(item.startDay)} ${item.startTime} – ${day(item.endDay)} ${item.endTime ?? ''}`.trim();
  return `${day(item.startDay)} ${item.startTime}${item.endTime ? `–${item.endTime}` : ''}`;
}
