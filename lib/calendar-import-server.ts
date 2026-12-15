import { createHash, randomUUID } from 'node:crypto';
import {
  CALENDAR_SOURCES_BUCKET,
  dateWarnings,
  dedupeKey,
  entryToItem,
  foldText,
  normalizeEntry,
  CALENDAR_ENTRY_COLUMNS,
  type CalendarCategory,
  type CalendarDraft,
  type CalendarImportKind,
  type CalendarScope,
  type DateWarning,
} from '@/lib/calendar';
import { extractDrafts, looksLikeIcs, parseIcs } from '@/lib/calendar-parse';
import { pdfToLines } from '@/lib/calendar-pdf';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Import do kalendáře (CAL-006/007/008/009/012/020/033/043, AUT-001). Volat jen po requireModulePermission('calendar').
 * Soubor: PDF (textová vrstva, do 15 MB) nebo .ics (do 2 MB); případně vložený text (do 100 kB).
 */

export const IMPORT_PDF_MAX = 15 * 1024 * 1024;
export const IMPORT_ICS_MAX = 2 * 1024 * 1024;
export const IMPORT_TEXT_MAX = 100_000;
const MULTIPART_OVERHEAD = 256 * 1024;

export type ImportSource = {
  kind: CalendarImportKind;
  fileName: string | null;
  buffer: Buffer | null;
  text: string;
  sha256: string | null;
  fields: FormData;
};

export type ImportError = { code: 'invalid_input' | 'invalid_file' | 'file_too_large'; status: number };

export async function readImportSource(req: Request): Promise<ImportSource | ImportError> {
  if (Number(req.headers.get('content-length') || 0) > IMPORT_PDF_MAX + MULTIPART_OVERHEAD) return { code: 'file_too_large', status: 413 };
  const form = await req.formData().catch(() => null);
  if (!form) return { code: 'invalid_input', status: 400 };
  const file = form.get('file');
  const pasted = form.get('text');
  if (file instanceof File && file.size > 0) {
    if (file.size > IMPORT_PDF_MAX) return { code: 'file_too_large', status: 413 };
    const buffer = Buffer.from(await file.arrayBuffer());
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const fileName = file.name.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 200) || null;
    if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return { kind: 'pdf', fileName, buffer, text: '', sha256, fields: form };
    if (buffer.length <= IMPORT_ICS_MAX) {
      const text = buffer.toString('utf8');
      if (looksLikeIcs(text)) return { kind: 'ics', fileName, buffer, text, sha256, fields: form };
    }
    return { code: 'invalid_file', status: 400 };
  }
  if (typeof pasted === 'string' && pasted.trim()) {
    if (pasted.length > IMPORT_TEXT_MAX) return { code: 'file_too_large', status: 413 };
    if (looksLikeIcs(pasted)) return { kind: 'ics', fileName: null, buffer: null, text: pasted, sha256: null, fields: form };
    return { kind: 'text', fileName: null, buffer: null, text: pasted, sha256: null, fields: form };
  }
  return { code: 'invalid_input', status: 400 };
}

export async function extractFromSource(source: ImportSource, opts: { today: string; category: CalendarCategory | 'auto'; scope: CalendarScope }): Promise<CalendarDraft[]> {
  if (source.kind === 'ics') return parseIcs(source.text, opts);
  if (source.kind === 'pdf' && source.buffer) {
    const pages = await pdfToLines(source.buffer);
    return extractDrafts(pages, opts);
  }
  return extractDrafts([source.text], opts);
}

/** Aktivní import se stejným souborem (CAL-007). */
export async function findDuplicateImport(sha256: string | null) {
  if (!sha256) return null;
  const { data, error } = await getServerSupabase()
    .from('calendar_imports')
    .select('id, source_label, created_at, created_by_email')
    .eq('file_sha256', sha256)
    .is('rolled_back_at', null)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Poslední platná verze stejného zdroje (podle názvu), pro porovnání změn (CAL-009). */
export async function findPreviousImport(sourceLabel: string) {
  const { data, error } = await getServerSupabase()
    .from('calendar_imports')
    .select('id, source_label, file_name, created_at')
    .ilike('source_label', sourceLabel.replace(/[\\%_]/g, (c) => `\\${c}`))
    .is('rolled_back_at', null)
    .is('superseded_by', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export type DiffChange = { title: string; before: { start: string; end: string }; after: { start: string; end: string } };
export type ImportDiff = { added: string[]; removed: string[]; changed: DiffChange[]; unchanged: number };

/** Rozdíl mezi položkami předchozí verze a novými návrhy, párováno podle názvu bez diakritiky. */
export async function diffAgainstImport(importId: string, drafts: CalendarDraft[]): Promise<ImportDiff> {
  const { data, error } = await getServerSupabase().from('calendar_entries').select(CALENDAR_ENTRY_COLUMNS).eq('import_id', importId).limit(1000);
  if (error) throw error;
  const before = new Map<string, { title: string; start: string; end: string }>();
  for (const row of data ?? []) {
    const item = entryToItem(normalizeEntry(row as Record<string, unknown>));
    if (!item) continue;
    before.set(foldText(item.title_cs).trim(), { title: item.title_cs, start: `${item.startDay}${item.startTime ? ` ${item.startTime}` : ''}`, end: item.endDay });
  }
  const diff: ImportDiff = { added: [], removed: [], changed: [], unchanged: 0 };
  const seen = new Set<string>();
  for (const d of drafts) {
    const key = foldText(d.title).trim();
    seen.add(key);
    const prev = before.get(key);
    const after = { start: `${d.startDay}${d.startTime ? ` ${d.startTime}` : ''}`, end: d.endDay };
    if (!prev) diff.added.push(d.title);
    else if (prev.start !== after.start || prev.end !== after.end) diff.changed.push({ title: d.title, before: { start: prev.start, end: prev.end }, after });
    else diff.unchanged += 1;
  }
  for (const [key, prev] of before) if (!seen.has(key)) diff.removed.push(prev.title);
  return diff;
}

/** Které návrhy už v kalendáři jsou (stejný dedupe_key). */
export async function existingDedupeKeys(keys: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  const supabase = getServerSupabase();
  for (let i = 0; i < keys.length; i += 200) {
    const { data, error } = await supabase.from('calendar_entries').select('dedupe_key').in('dedupe_key', keys.slice(i, i + 200));
    if (error) throw error;
    for (const row of data ?? []) found.add(String(row.dedupe_key));
  }
  return found;
}

export type PreviewDraft = CalendarDraft & { warnings: DateWarning[]; exists: boolean };

export async function annotateDrafts(drafts: CalendarDraft[], scope: CalendarScope, today: string): Promise<PreviewDraft[]> {
  const keys = drafts.map((d) => dedupeKey(d.title, d.startDay, d.startTime, scope));
  const existing = await existingDedupeKeys(keys);
  return drafts.map((d, i) => ({ ...d, scope, warnings: dateWarnings(d.startDay, d.endDay, today), exists: existing.has(keys[i]) }));
}

/** Uloží zdrojový soubor do privátního bucketu, vrací cestu. */
export async function storeSourceFile(source: ImportSource): Promise<string | null> {
  if (!source.buffer || source.kind === 'text') return null;
  const ext = source.kind === 'pdf' ? 'pdf' : 'ics';
  const path = `${new Date().getFullYear()}/${randomUUID()}.${ext}`;
  const { error } = await getServerSupabase()
    .storage.from(CALENDAR_SOURCES_BUCKET)
    .upload(path, source.buffer, { contentType: source.kind === 'pdf' ? 'application/pdf' : 'text/calendar', upsert: false });
  if (error) throw error;
  return path;
}
