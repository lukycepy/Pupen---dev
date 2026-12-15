import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { CALENDAR_AUDIENCES, CALENDAR_CATEGORIES, CALENDAR_TEAMS } from '@/lib/calendar';
import { getServerSupabase } from '@/lib/supabase-server';
import { bulkSchema } from '../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hromadná správa vybraných položek (CAL-019): smazání, změna kategorie, audience nebo týmu. */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'calendar', 'edit');
    const parsed = bulkSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { ids, action, value } = parsed.data;
    const supabase = getServerSupabase();
    let affected = 0;
    if (action === 'delete') {
      const { data, error } = await supabase.from('calendar_entries').delete().in('id', ids).select('id');
      if (error) throw error;
      affected = data?.length ?? 0;
    } else {
      let patch: Record<string, string | null>;
      if (action === 'set_category' && CALENDAR_CATEGORIES.includes(value as never)) patch = { category: value as string };
      else if (action === 'set_audience' && CALENDAR_AUDIENCES.includes(value as never)) patch = { audience: value as string };
      else if (action === 'set_team' && (value === null || CALENDAR_TEAMS.includes(value as never))) patch = { team: value ?? null };
      else return jsonError('invalid_input', 400);
      const { data, error } = await supabase.from('calendar_entries').update(patch).in('id', ids).select('id');
      if (error) throw error;
      affected = data?.length ?? 0;
    }
    await logAdminAction(ctx, { action: `calendar.bulk_${action}`, targetType: 'calendar_entry', details: { count: affected, value: value ?? null } });
    return NextResponse.json({ affected }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/calendar/entries/bulk');
  }
}
