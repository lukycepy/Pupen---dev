import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * Vrácení importu (CAL-019, CAL-020): smaže všechny jeho položky (i ručně upravené) a označí import jako vrácený.
 * Záznam v historii zůstává. Soubor stejného obsahu pak jde naimportovat znovu.
 */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'calendar', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const { data: row, error } = await supabase.from('calendar_imports').select('id, source_label, rolled_back_at').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!row) return jsonError('not_found', 404);
    if (row.rolled_back_at) return jsonError('invalid_status', 409);
    const { data: removed, error: deleteError } = await supabase.from('calendar_entries').delete().eq('import_id', id).select('id');
    if (deleteError) throw deleteError;
    const { error: updateError } = await supabase.from('calendar_imports').update({ rolled_back_at: new Date().toISOString() }).eq('id', id);
    if (updateError) throw updateError;
    await logAdminAction(ctx, { action: 'calendar.import_rolled_back', targetType: 'calendar_import', targetId: id, details: { source_label: row.source_label, removed: removed?.length ?? 0 } });
    return NextResponse.json({ removed: removed?.length ?? 0 }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/calendar/imports/[id]/rollback');
  }
}
