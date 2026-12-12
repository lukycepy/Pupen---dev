import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireEventCheckIn } from '@/lib/events/checkin-access';
import { OFFLINE_HASH_PREFIX, type OfflineManifest } from '@/lib/tickets/offline-checkin-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const h = (token: string) => crypto.createHash('sha256').update(`${OFFLINE_HASH_PREFIX}${token}`).digest('hex');

/** GET ?eventId= – seznam vstupenek akce pro offline check-in (jen otisky tokenů, žádné tokeny). */
export async function GET(req: Request) {
  try {
    const eventId = String(new URL(req.url).searchParams.get('eventId') || '').trim();
    const { user } = await requireEventCheckIn(req, eventId);
    if (!/^[0-9a-f-]{36}$/i.test(eventId)) return NextResponse.json({ error: 'Missing eventId' }, { status: 400 });
    const supabase = getServerSupabase();
    const [ev, rows, checkins] = await Promise.all([
      supabase.from('events').select('id, title').eq('id', eventId).maybeSingle(),
      supabase.from('rsvp').select('id, name, email, status, attendees, qr_token, qr_code, revoked_qr_tokens, pricing_label, expires_at').eq('event_id', eventId).limit(5000),
      supabase.from('rsvp_checkins').select('rsvp_id, checked_in_at, checked_in_by_email').eq('event_id', eventId).limit(5000),
    ]);
    if (rows.error) throw rows.error;
    const ci = new Map(((checkins.data || []) as Array<{ rsvp_id: string; checked_in_at: string; checked_in_by_email: string | null }>).map((c) => [c.rsvp_id, c]));
    const revoked = new Set<string>();
    const now = Date.now();
    const tickets = ((rows.data || []) as Array<Record<string, any>>).map((r) => {
      for (const t of (r.revoked_qr_tokens || []) as string[]) revoked.add(h(t));
      const tokens = Array.from(new Set([r.qr_token, r.qr_code].filter(Boolean))) as string[];
      let status = String(r.status || '');
      if (status === 'reserved' && r.expires_at && new Date(r.expires_at).getTime() <= now) status = 'expired';
      const c = ci.get(String(r.id));
      return {
        rsvpId: String(r.id),
        name: String(r.name || ''),
        email: String(r.email || ''),
        hashes: tokens.map(h),
        status,
        attendeesCount: Array.isArray(r.attendees) ? Math.max(1, r.attendees.length) : 1,
        checkedInAt: c?.checked_in_at || null,
        checkedInBy: c?.checked_in_by_email || null,
        label: r.pricing_label ? String(r.pricing_label) : null,
      };
    });
    await supabase.from('admin_logs').insert([{ admin_email: user.email || 'staff', admin_name: 'CheckIn', action: 'TICKET_OFFLINE_MANIFEST', target_id: eventId, details: { tickets: tickets.length } }]);
    const body: OfflineManifest = { eventId, eventTitle: String(ev.data?.title || ''), generatedAt: new Date().toISOString(), tickets, revokedHashes: Array.from(revoked) };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Error';
    return NextResponse.json({ error: msg }, { status: msg === 'Unauthorized' ? 401 : msg === 'Forbidden' ? 403 : 500 });
  }
}
