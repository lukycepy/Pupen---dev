import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireEventCheckIn } from '@/lib/events/checkin-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?eventId=… – posledních 60 pokusů o odbavení + souhrn (anti-fraud přehled pro čtečku v QRTab). */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const eventId = String(url.searchParams.get('eventId') || '').trim();
    await requireEventCheckIn(req, eventId);
    if (!/^[0-9a-f-]{36}$/i.test(eventId)) return NextResponse.json({ ok: false, error: 'Missing eventId' }, { status: 400 });
    const supabase = getServerSupabase();

    const [attempts, checkins, tickets] = await Promise.all([
      supabase
        .from('ticket_scan_attempts')
        .select('id, created_at, rsvp_id, result, signature, scanned_by_email, source, suspicious, details')
        .eq('event_id', eventId)
        .order('created_at', { ascending: false })
        .limit(60),
      supabase.from('rsvp_checkins').select('id', { count: 'exact', head: true }).eq('event_id', eventId),
      supabase.from('rsvp').select('id', { count: 'exact', head: true }).eq('event_id', eventId).eq('status', 'confirmed'),
    ]);

    const rows = attempts.error ? [] : attempts.data || [];
    const summary = rows.reduce(
      (acc: Record<string, number>, row: { result?: string; suspicious?: boolean }) => {
        acc[row.result || 'unknown'] = (acc[row.result || 'unknown'] || 0) + 1;
        if (row.suspicious) acc.suspicious = (acc.suspicious || 0) + 1;
        return acc;
      },
      {},
    );

    return NextResponse.json(
      {
        ok: true,
        attempts: rows,
        summary,
        checkedIn: checkins.count || 0,
        confirmedTickets: tickets.count || 0,
        scanLogAvailable: !attempts.error,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Error';
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
