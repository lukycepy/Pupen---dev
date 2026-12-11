import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { getPublishedEvent } from '@/lib/events/live';
import { isUuid } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?event=<uuid>&section=schedule|raffle|sponsors|wall */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const id = u.searchParams.get('event') || '';
  const section = u.searchParams.get('section') || '';
  if (!isUuid(id)) return NextResponse.json({ ok: false, error: 'INVALID_ID' }, { status: 400 });
  const ev = await getPublishedEvent(id);
  if (!ev) return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
  const sb = getServerSupabase();
  const noStore = { headers: { 'Cache-Control': 'no-store' } };
  if (section === 'schedule') {
    const r = await sb.from('event_schedule_items').select('id, starts_at, ends_at, title_cs, title_en, stage, description').eq('event_id', id).order('starts_at').order('sort_order');
    return NextResponse.json({ ok: true, rows: r.data || [] }, noStore);
  }
  if (section === 'raffle') {
    const r = await sb.from('event_raffle_prizes').select('id, prize_name, donor, winning_ticket_number, status').eq('event_id', id).order('sort_order').order('created_at');
    const rows = (r.data || []).map((p) => (p.status === 'pending' ? { ...p, winning_ticket_number: null } : p));
    return NextResponse.json({ ok: true, rows }, noStore);
  }
  if (section === 'sponsors') {
    const r = await sb.from('event_sponsors').select('id, name, tier, logo_url, website_url').eq('event_id', id).order('sort_order').order('created_at');
    return NextResponse.json({ ok: true, rows: r.data || [] }, noStore);
  }
  if (section === 'wall') {
    if (!ev.wall_enabled) return NextResponse.json({ ok: true, enabled: false, rows: [] }, noStore);
    const r = await sb.from('event_wall_photos').select('id, image_url, caption, author_nick').eq('event_id', id).eq('status', 'approved').order('created_at', { ascending: false }).limit(200);
    return NextResponse.json({ ok: true, enabled: true, rows: r.data || [] }, noStore);
  }
  return NextResponse.json({ ok: false, error: 'INVALID_SECTION' }, { status: 400 });
}
