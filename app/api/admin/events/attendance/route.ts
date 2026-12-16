import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import { NO_SHOW_MIN_DEFAULT, findNoShows, summarizeAttendance, type AttendanceEvent, type AttendanceRow } from '@/lib/attendance';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Docházka (přihlášeno vs. dorazilo) po akcích a evidence opakovaných no-show (EVT-032, EVT-033).
 * Jen proběhlé akce s povolenými registracemi; oprávnění events/view, parametr `min` = práh no-show (výchozí 3).
 */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'events', 'view');
    const min = Math.min(20, Math.max(1, Number(new URL(req.url).searchParams.get('min')) || NO_SHOW_MIN_DEFAULT));
    const supabase = getServerSupabase();
    const { data: events, error } = await supabase
      .from('events')
      .select('id, title_cs, title_en, starts_at')
      .is('deleted_at', null)
      .eq('registration_enabled', true)
      .neq('status', 'draft')
      .neq('status', 'cancelled')
      .lt('starts_at', new Date().toISOString())
      .order('starts_at', { ascending: false })
      .limit(200);
    if (error) throw error;
    const list = (events ?? []) as AttendanceEvent[];
    let rows: AttendanceRow[] = [];
    if (list.length) {
      const { data, error: regError } = await supabase
        .from('event_registrations')
        .select('event_id, email, full_name, status, checked_in_at')
        .in('event_id', list.map((e) => e.id))
        .is('anonymized_at', null)
        .limit(20000);
      if (regError) throw regError;
      rows = (data ?? []) as AttendanceRow[];
    }
    return NextResponse.json({ min, events: summarizeAttendance(list, rows), noShows: findNoShows(list, rows, min) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/attendance');
  }
}
