import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uuidSchema } from '@/lib/admin-content-server';
import { CALENDAR_ENTRY_COLUMNS, dateWarnings, todayPrague } from '@/lib/calendar';
import { getServerSupabase } from '@/lib/supabase-server';
import { entryColumns, entrySchema } from '../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Úprava položky, včetně přesunu drag & drop v admin kalendáři (CAL-017): klient posílá celý formulář. */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'calendar', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = entrySchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase.from('calendar_entries').select(CALENDAR_ENTRY_COLUMNS).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    const columns = entryColumns(parsed.data);
    const { data, error } = await supabase.from('calendar_entries').update(columns).eq('id', id).select(CALENDAR_ENTRY_COLUMNS).single();
    if (error) {
      if ((error as { code?: string }).code === '23505') return jsonError('duplicate', 409);
      throw error;
    }
    const { dedupe_key: _key, ...auditable } = columns;
    void _key;
    const { oldValue, newValue } = diffFields(current as Record<string, unknown>, auditable);
    await logAdminAction(ctx, { action: 'calendar.entry_updated', targetType: 'calendar_entry', targetId: id, oldValue, newValue });
    return NextResponse.json({ item: data, warnings: dateWarnings(parsed.data.start_day, parsed.data.end_day, todayPrague()) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/calendar/entries/[id]');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'calendar', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('calendar_entries').delete().eq('id', id).select('title_cs, start_date, starts_at').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'calendar.entry_deleted', targetType: 'calendar_entry', targetId: id, oldValue: data });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/calendar/entries/[id]');
  }
}
