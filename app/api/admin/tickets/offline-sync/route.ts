import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { requireEventCheckIn } from '@/lib/events/checkin-access';
import { recordScanAttempt } from '@/lib/tickets/scan-log';
import type { OfflineScanInput, OfflineSyncResult } from '@/lib/tickets/offline-checkin-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_SKEW_MS = 72 * 3_600_000;

/**
 * POST { eventId, deviceId, scans: [{ localId, rsvpId, scannedAt }] } – odeslání offline fronty.
 * Nikdy nepřepíše dřívější check-in (upsert ignoreDuplicates); čas odbavení = čas skenu v zařízení
 * (omezený na posledních 72 h a ne do budoucna).
 */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const body = (await req.json().catch(() => ({}))) as { eventId?: unknown; deviceId?: unknown; scans?: unknown };
    const eventId = String(body.eventId || '').trim();
    const { user, scope } = await requireEventCheckIn(req, eventId);
    const supabase = getServerSupabase();
    const scans = (Array.isArray(body.scans) ? body.scans : []).slice(0, 2000) as OfflineScanInput[];
    const deviceId = String(body.deviceId || '').slice(0, 64);
    const by = user.email || 'staff';
    const now = Date.now();
    const results: OfflineSyncResult[] = [];

    const ids = Array.from(new Set(scans.map((s) => String(s?.rsvpId || '')).filter((x) => /^[0-9a-f-]{36}$/i.test(x))));
    const rows = ids.length ? await supabase.from('rsvp').select('id, event_id, status, expires_at').in('id', ids) : { data: [], error: null };
    if (rows.error) throw rows.error;
    const byId = new Map(((rows.data || []) as Array<{ id: string; event_id: string; status: string; expires_at: string | null }>).map((r) => [r.id, r]));

    for (const s of scans) {
      const localId = String(s?.localId || '').slice(0, 64);
      const rsvpId = String(s?.rsvpId || '');
      const r = byId.get(rsvpId);
      if (!r || r.event_id !== eventId) {
        results.push({ localId, rsvpId, status: 'invalid' });
        continue;
      }
      const ok = r.status === 'confirmed' || r.status === 'paid';
      if (!ok) {
        results.push({ localId, rsvpId, status: 'rejected', reason: r.status });
        continue;
      }
      let at = new Date(String(s?.scannedAt || '')).getTime();
      if (!Number.isFinite(at) || at > now || now - at > MAX_SKEW_MS) at = now;
      const iso = new Date(at).toISOString();
      const source = `${scope === 'staff' ? 'staff:' : ''}offline`;
      const ins = await supabase
        .from('rsvp_checkins')
        .upsert([{ event_id: eventId, rsvp_id: rsvpId, checked_in_at: iso, checked_in_by_email: by, source, raw: { offline: true, deviceId, localId } }], { onConflict: 'event_id,rsvp_id', ignoreDuplicates: true })
        .select('id')
        .maybeSingle();
      if (ins.error) throw ins.error;
      if (!ins.data) {
        const existing = await supabase.from('rsvp_checkins').select('checked_in_at').eq('event_id', eventId).eq('rsvp_id', rsvpId).maybeSingle();
        results.push({ localId, rsvpId, status: 'already', checkedInAt: existing.data?.checked_in_at || null });
        continue;
      }
      await supabase.from('rsvp').update({ checked_in: true, checked_in_at: iso }).eq('id', rsvpId).eq('checked_in', false);
      await recordScanAttempt(supabase, { eventId, rsvpId, result: 'offline_checked_in', scannedBy: by, source, details: { deviceId, scannedAt: iso } });
      results.push({ localId, rsvpId, status: 'synced', checkedInAt: iso });
    }

    await supabase.from('admin_logs').insert([
      { admin_email: by, admin_name: 'CheckIn', action: 'TICKET_OFFLINE_SYNC', target_id: eventId, details: { deviceId, total: scans.length, synced: results.filter((r) => r.status === 'synced').length } },
    ]);
    return NextResponse.json({ ok: true, results });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Error';
    return NextResponse.json({ error: msg }, { status: msg === 'Unauthorized' ? 401 : msg === 'Forbidden' ? 403 : 500 });
  }
}
