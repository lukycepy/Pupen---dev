import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireModulePermission } from '@/lib/auth';
import { todayPrague } from '@/lib/calendar';
import { annotateDrafts, diffAgainstImport, extractFromSource, findDuplicateImport, findPreviousImport, readImportSource } from '@/lib/calendar-import-server';
import { rateLimit } from '@/lib/rate-limit';
import { importOptionsSchema } from '../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Krok 1 importu (CAL-006/008): vytěží návrhy z PDF, .ics nebo vloženého textu a nic neukládá.
 * Vrací varování k datům (CAL-043), návrhy, které už v kalendáři jsou (CAL-007), shodný už nahraný soubor
 * a rozdíl proti předchozí verzi stejného zdroje (CAL-009).
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'calendar', 'edit');
    if (!rateLimit(`calendar-preview:${ctx.user.id}`, 30, 10 * 60 * 1000).ok) return jsonError('rate_limited', 429);
    const source = await readImportSource(req);
    if (!('kind' in source)) return jsonError(source.code, source.status);
    const options = importOptionsSchema.safeParse({
      source_label: source.fields.get('source_label'),
      category: source.fields.get('category'),
      scope: source.fields.get('scope'),
    });
    if (!options.success) return jsonError('invalid_input', 400);
    const today = todayPrague();
    let drafts;
    try {
      drafts = await extractFromSource(source, { today, category: options.data.category, scope: options.data.scope });
    } catch (error) {
      console.error('[admin/calendar/imports/preview] extrakce:', error instanceof Error ? error.message : error);
      return jsonError('invalid_file', 400);
    }
    const [annotated, duplicate, previous] = await Promise.all([
      annotateDrafts(drafts, options.data.scope, today),
      findDuplicateImport(source.sha256),
      findPreviousImport(options.data.source_label),
    ]);
    const diff = previous ? await diffAgainstImport(previous.id, drafts) : null;
    return NextResponse.json(
      { kind: source.kind, file_name: source.fileName, sha256: source.sha256, drafts: annotated, duplicate_import: duplicate, previous_import: previous, diff },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/calendar/imports/preview');
  }
}
