import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { CALENDAR_IMPORT_COLUMNS, dedupeKey, draftToColumns } from '@/lib/calendar';
import { findDuplicateImport, readImportSource, storeSourceFile } from '@/lib/calendar-import-server';
import { rateLimit } from '@/lib/rate-limit';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { importCommitSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Historie importů (CAL-020): kdo, kdy, jaký soubor, kolik položek, stav (vráceno / nahrazeno). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'calendar', 'view');
    const { data, error } = await getServerSupabase().from('calendar_imports').select(CALENDAR_IMPORT_COLUMNS).order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    return NextResponse.json({ items: data ?? [], canEdit: effectiveAccess(ctx.profile, 'calendar') === 'edit' }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/calendar/imports');
  }
}

/**
 * Krok 2 importu: uloží zkontrolované a ručně upravené položky (CAL-008). Multipart: stejný soubor/text jako
 * u náhledu + pole `payload` (JSON podle importCommitSchema). Stejný soubor podruhé → 409 duplicate_import (CAL-007).
 * Volitelně nahradí předchozí verzi stejného zdroje (CAL-009) v jedné transakci (calendar_apply_import).
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'calendar', 'edit');
    if (!rateLimit(`calendar-import:${ctx.user.id}`, 20, 60 * 60 * 1000).ok) return jsonError('rate_limited', 429);
    const source = await readImportSource(req);
    if (!('kind' in source)) return jsonError(source.code, source.status);
    let payload: unknown = null;
    try {
      const raw = source.fields.get('payload');
      payload = typeof raw === 'string' && raw.length <= 1_000_000 ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }
    const parsed = importCommitSchema.safeParse(payload);
    if (!parsed.success) return jsonError('invalid_input', 400);
    const input = parsed.data;
    if (await findDuplicateImport(source.sha256)) return jsonError('duplicate_import', 409);

    const supabase = getServerSupabase();
    if (input.supersede_import_id) {
      const { data: prev, error } = await supabase.from('calendar_imports').select('id').eq('id', input.supersede_import_id).is('rolled_back_at', null).is('superseded_by', null).maybeSingle();
      if (error) throw error;
      if (!prev) return jsonError('conflict', 409);
    }

    const filePath = await storeSourceFile(source);
    const { data: created, error: createError } = await supabase
      .from('calendar_imports')
      .insert({
        kind: source.kind,
        source_label: input.source_label,
        file_name: source.fileName,
        file_sha256: source.sha256,
        file_path: filePath,
        created_by: ctx.user.id,
        created_by_email: ctx.profile.email ?? ctx.user.email ?? null,
      })
      .select('id')
      .single();
    if (createError) {
      if ((createError as { code?: string }).code === '23505') return jsonError('duplicate_import', 409);
      throw createError;
    }

    const rows = input.entries.map((e) => ({
      title_cs: e.title,
      category: e.category,
      scope: input.scope,
      audience: input.audience,
      team: null,
      location: e.location,
      room_key: e.room_key,
      ...draftToColumns({ startDay: e.start_day, endDay: e.end_day, startTime: e.start_time, endTime: e.end_time }),
      is_tentative: e.is_tentative,
      is_background: e.is_background,
      tags: [],
      url: null,
      has_source_file: filePath !== null,
      source_page: e.source_page,
      source_text: e.source_text,
      external_uid: e.external_uid,
      dedupe_key: dedupeKey(e.title, e.start_day, e.start_time, input.scope),
      created_by: ctx.user.id,
    }));
    const { data: inserted, error: applyError } = await supabase.rpc('calendar_apply_import', {
      p_import_id: created.id,
      p_supersede_id: input.supersede_import_id,
      p_entries: rows,
    });
    if (applyError) {
      // Import bez položek nesmí blokovat opakování se stejným souborem.
      await supabase.from('calendar_imports').update({ rolled_back_at: new Date().toISOString() }).eq('id', created.id);
      throw applyError;
    }
    const count = typeof inserted === 'number' ? inserted : 0;
    await logAdminAction(ctx, {
      action: 'calendar.import_created',
      targetType: 'calendar_import',
      targetId: created.id,
      newValue: { kind: source.kind, source_label: input.source_label, file_name: source.fileName, inserted: count, skipped: rows.length - count, superseded: input.supersede_import_id },
    });
    return NextResponse.json({ id: created.id, inserted: count, skipped: rows.length - count }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/calendar/imports');
  }
}
