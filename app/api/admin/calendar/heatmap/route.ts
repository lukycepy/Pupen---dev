import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import { heatmap } from '@/lib/calendar-extras';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hustota akcí po semestrech za poslední tři roky (CAL-045). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'calendar', 'view');
    const since = `${new Date().getFullYear() - 3}-09-01`;
    const { data, error } = await getServerSupabase().from('events').select('starts_at').is('deleted_at', null).neq('status', 'draft').neq('status', 'cancelled').gte('starts_at', since).limit(5000);
    if (error) throw error;
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' });
    return NextResponse.json({ rows: heatmap((data ?? []).map((e) => day.format(new Date(e.starts_at)))) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/calendar/heatmap');
  }
}
