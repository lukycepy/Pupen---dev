/** Serverová část importu harmonogramu: porovnání s DB a zápis bez duplicit. Volat jen za guardem. */
import { getServerSupabase } from '@/lib/supabase-server';
import { buildScheduleFingerprint, type FingerprintInput } from '@/lib/schedule/fingerprint';

export type ImportMode = 'skip' | 'update';

export type ImportRow = FingerprintInput & {
  title_en: string | null;
  end_date: string | null;
  category: string;
  scope: string;
  study_form: string;
  academic_year: string | null;
  source_document: string | null;
  location: string | null;
};

type ExistingRow = FingerprintInput & { id: string; category: string | null; location: string | null; source_document: string | null };

const PAGE = 1000;

/** Existující termíny jen v rozsahu počátečních dat importovaných položek (start_date je součástí otisku). */
async function loadExisting(rows: FingerprintInput[]): Promise<Map<string, ExistingRow>> {
  const map = new Map<string, ExistingRow>();
  const dates = rows.map((r) => String(r.start_date).slice(0, 10)).sort();
  if (!dates.length) return map;
  const supabase = getServerSupabase();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('academic_schedule')
      .select('id,title,start_date,end_date,scope,study_form,category,location,source_document')
      .gte('start_date', dates[0])
      .lte('start_date', dates[dates.length - 1])
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const row of (data || []) as ExistingRow[]) {
      const key = buildScheduleFingerprint(row);
      if (!map.has(key)) map.set(key, row);
    }
    if (!data || data.length < PAGE) return map;
  }
}

const clean = (v: string | null | undefined) => String(v || '').replace(/\s+/g, ' ').trim();

/** Změny, které by „aktualizace“ zapsala. Prázdná nová hodnota nikdy nepřepíše vyplněnou. */
function patchFor(row: { category: string; location: string | null; source_document?: string | null }, old: ExistingRow) {
  const patch: Record<string, string> = {};
  if (clean(row.location) && clean(row.location) !== clean(old.location)) patch.location = clean(row.location);
  if (row.category && row.category !== old.category) patch.category = row.category;
  if (row.source_document && row.source_document !== old.source_document) patch.source_document = row.source_document;
  return patch;
}

export async function annotateDuplicates<T extends FingerprintInput & { category: string; location: string | null }>(rows: T[]) {
  const existing = await loadExisting(rows);
  return rows.map((r) => {
    const old = existing.get(buildScheduleFingerprint(r));
    if (!old) return { ...r, isDuplicate: false, hasDiff: false };
    // samotná změna názvu souboru není důvod nabízet aktualizaci
    const patch = patchFor({ category: r.category, location: r.location }, old);
    return { ...r, selected: false, isDuplicate: true, existingId: old.id, hasDiff: Object.keys(patch).length > 0 };
  });
}

// Zápisy jdou za sebou, aby dva souběžné importy (dvě karty, dva admini) nevložily totéž. Platí pro jednu instanci aplikace.
let queue: Promise<unknown> = Promise.resolve();

export function importScheduleRows(rows: ImportRow[], mode: ImportMode) {
  const run = queue.then(() => writeRows(rows, mode));
  queue = run.catch(() => undefined);
  return run;
}

async function writeRows(rows: ImportRow[], mode: ImportMode) {
  const supabase = getServerSupabase();
  const existing = await loadExisting(rows);
  const seen = new Set<string>();
  const inserts: ImportRow[] = [];
  const updates: Array<{ id: string; patch: Record<string, string> }> = [];
  let skipped = 0;
  for (const row of rows) {
    const key = buildScheduleFingerprint(row);
    const old = existing.get(key);
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    if (!old) {
      inserts.push(row);
      continue;
    }
    const patch = mode === 'update' ? patchFor(row, old) : {};
    if (Object.keys(patch).length) updates.push({ id: old.id, patch });
    else skipped += 1;
  }

  if (inserts.length) {
    const { error } = await supabase.from('academic_schedule').insert(inserts);
    if (error) throw new Error(error.message);
  }
  for (const u of updates) {
    const { error } = await supabase.from('academic_schedule').update({ ...u.patch, updated_at: new Date().toISOString() }).eq('id', u.id);
    if (error) throw new Error(error.message);
  }
  return { inserted: inserts.length, updated: updates.length, skipped };
}
