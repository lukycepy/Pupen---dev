import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireEventCheckIn } from '@/lib/events/checkin-access';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { verifyTicketCode } from '@/lib/tickets/signing';
import { loadTicketValidation } from '@/lib/tickets/validation';
import { countRecentScans, hashTicketToken, recordScanAttempt, type ScanResult } from '@/lib/tickets/scan-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface TicketCheckInBody {
  eventId?: unknown;
  event_id?: unknown;
  rsvpId?: unknown;
  rsvp_id?: unknown;
  token?: unknown;
  qr?: unknown;
  checkedIn?: unknown;
  source?: unknown;
}

/** Kolik skenů stejné vstupenky za 10 min je už podezřelé (předávání QR, screenshoty). */
const REPEAT_SCAN_THRESHOLD = 3;
/** Rate-limit čtečky na jednoho pořadatele. */
const SCANS_PER_MINUTE = 120;

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

const ERROR_BY_STATUS: Record<string, { error: string; http: number }> = {
  cancelled: { error: 'Cancelled', http: 400 },
  expired: { error: 'Expired', http: 400 },
  awaiting_payment: { error: 'AwaitingPayment', http: 400 },
  waitlist: { error: 'Waitlist', http: 400 },
};

/**
 * POST /api/admin/tickets/check-in – odbavení vstupenky čtečkou (QR / ruční kód).
 * Odpověď vždy nese `status`: checked_in | already_checked_in | unchecked | invalid | invalid_signature |
 * wrong_event | cancelled | expired | awaiting_payment | waitlist | rate_limited (+ `suspicious`).
 */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;

  try {
    const body = toRecord(await req.json().catch(() => ({}))) as TicketCheckInBody;
    const eventId = String(body.eventId || body.event_id || '').trim();
    // Admin, nebo organizátor / dobrovolník této akce (event_staff, směna s grants_check_in).
    const { user, scope } = await requireEventCheckIn(req, eventId);
    const supabase = getServerSupabase();
    const rsvpId = String(body.rsvpId || body.rsvp_id || '').trim();
    const code = verifyTicketCode(body.token || body.qr || '');
    const token = code.token;
    const checkedIn = body.checkedIn === false ? false : true;
    const source = body.source ? `${scope === 'staff' ? 'staff:' : ''}${String(body.source)}`.slice(0, 40) : scope === 'staff' ? 'staff' : null;
    const scannedBy = user.email || 'admin';
    const ip = getClientIp(req);
    const userAgent = req.headers.get('user-agent');
    const tokenHash = hashTicketToken(token);
    const log = (result: ScanResult, extra: { rsvpId?: string | null; eventId?: string | null; suspicious?: boolean; details?: Record<string, unknown> } = {}) =>
      recordScanAttempt(supabase, {
        eventId: extra.eventId ?? eventId,
        rsvpId: extra.rsvpId ?? null,
        tokenHash,
        result,
        signature: code.signature,
        scannedBy,
        source,
        ip,
        userAgent,
        suspicious: extra.suspicious,
        details: extra.details,
      });

    if (!eventId) return NextResponse.json({ error: 'Missing eventId', status: 'invalid' }, { status: 400 });
    if (!rsvpId && !token) return NextResponse.json({ error: 'Missing rsvpId/token', status: 'invalid' }, { status: 400 });

    const rl = await rateLimit({ bucket: 'ticket_checkin', key: user.id || scannedBy, windowMs: 60_000, max: SCANS_PER_MINUTE });
    if (!rl.ok) {
      await log('rate_limited', { suspicious: true });
      return NextResponse.json({ error: 'RateLimited', status: 'rate_limited' }, { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.retryAfterMs / 1000)) } });
    }

    // Padělaný / přepsaný QR: podpis nesedí → odmítnout ještě před dotazem na vstupenku.
    if (!rsvpId && code.signature === 'invalid') {
      await log('invalid_signature', { suspicious: true });
      return NextResponse.json({ error: 'InvalidSignature', status: 'invalid_signature', suspicious: true }, { status: 400 });
    }

    const validation = await loadTicketValidation(supabase, { token, eventId, rsvpId, lang: 'cs' });
    if (!validation.found) {
      // Existuje vstupenka, ale na jinou akci?
      if (token) {
        const other = await loadTicketValidation(supabase, { token, lang: 'cs' });
        if (other.found) {
          await log('wrong_event', { rsvpId: other.ticket.rsvpId, details: { ticketEventId: other.ticket.eventId } });
          return NextResponse.json(
            {
              error: 'WrongEvent',
              status: 'wrong_event',
              ticket: { name: other.ticket.name, eventId: other.ticket.eventId, eventTitle: other.ticket.eventTitle, eventDate: other.ticket.eventDate },
            },
            { status: 409 },
          );
        }
      }
      // Vstupenka byla předána jinému účastníkovi → starý QR je zneplatněný.
      if (token) {
        const revoked = await supabase.from('rsvp').select('id, event_id, transferred_at').contains('revoked_qr_tokens', [token]).limit(1).maybeSingle();
        if (!revoked.error && revoked.data) {
          await log('transferred', { rsvpId: String(revoked.data.id), suspicious: true, details: { transferredAt: revoked.data.transferred_at } });
          return NextResponse.json({ error: 'Transferred', status: 'transferred', suspicious: true, transferredAt: revoked.data.transferred_at }, { status: 409 });
        }
      }
      const recent = await countRecentScans(supabase, tokenHash);
      const suspicious = recent + 1 >= REPEAT_SCAN_THRESHOLD;
      await log('invalid', { suspicious });
      return NextResponse.json({ error: 'Not found', status: 'invalid', suspicious }, { status: 404 });
    }

    const r = validation.ticket;
    const mapped = ERROR_BY_STATUS[validation.validationStatus];
    if (mapped) {
      await log(validation.validationStatus as ScanResult, { rsvpId: r.rsvpId });
      return NextResponse.json({ error: mapped.error, status: validation.validationStatus, validation, ticket: r }, { status: mapped.http });
    }

    const now = new Date();

    if (checkedIn) {
      if (r.checkedIn) {
        const recent = await countRecentScans(supabase, tokenHash);
        const suspicious = recent + 1 >= REPEAT_SCAN_THRESHOLD;
        await log('already_checked_in', {
          rsvpId: r.rsvpId,
          suspicious,
          details: { firstCheckedInAt: r.firstCheckedInAt, firstCheckedInBy: r.firstCheckedInBy, repeatScans: recent + 1 },
        });
        return NextResponse.json({
          ok: true,
          status: 'already_checked_in',
          rsvpId: r.rsvpId,
          suspicious,
          repeatScans: recent + 1,
          ticket: validation.ticket,
        });
      }

      const ins = await supabase
        .from('rsvp_checkins')
        .upsert(
          [
            {
              event_id: eventId,
              rsvp_id: r.rsvpId,
              checked_in_at: now.toISOString(),
              checked_in_by_email: scannedBy,
              source,
              raw: { tokenHash, signature: code.signature, by: scannedBy },
            },
          ],
          { onConflict: 'event_id,rsvp_id', ignoreDuplicates: true },
        )
        .select('id')
        .maybeSingle();
      if (ins.error) throw ins.error;

      // Souběh dvou čteček: upsert s ignoreDuplicates nic nevložil → někdo byl rychlejší.
      if (!ins.data) {
        const again = await loadTicketValidation(supabase, { token, eventId, rsvpId: r.rsvpId, lang: 'cs' });
        await log('already_checked_in', { rsvpId: r.rsvpId, details: { race: true } });
        return NextResponse.json({ ok: true, status: 'already_checked_in', rsvpId: r.rsvpId, ticket: again.found ? again.ticket : r });
      }

      await supabase.from('rsvp').update({ checked_in: true, checked_in_at: now.toISOString() }).eq('id', r.rsvpId);
      await log('checked_in', { rsvpId: r.rsvpId });

      await supabase.from('admin_logs').insert([
        {
          admin_email: scannedBy,
          admin_name: 'CheckIn',
          action: 'TICKET_CHECKIN',
          target_id: String(eventId),
          details: { rsvpId: r.rsvpId, tokenHash, signature: code.signature, email: r.email || null, name: r.name || null, source },
        },
      ]);

      return NextResponse.json({
        ok: true,
        status: 'checked_in',
        rsvpId: r.rsvpId,
        signature: code.signature,
        ticket: { ...validation.ticket, checkedIn: true, checkedInAt: now.toISOString(), firstCheckedInAt: now.toISOString(), firstCheckedInBy: scannedBy },
      });
    }

    if (!r.checkedIn) return NextResponse.json({ ok: true, status: 'already_not_checked_in', rsvpId: r.rsvpId, ticket: validation.ticket });

    await supabase.from('rsvp_checkins').delete().eq('event_id', eventId).eq('rsvp_id', r.rsvpId);
    await supabase.from('rsvp').update({ checked_in: false }).eq('id', r.rsvpId);
    await log('unchecked', { rsvpId: r.rsvpId });

    await supabase.from('admin_logs').insert([
      {
        admin_email: scannedBy,
        admin_name: 'CheckIn',
        action: 'TICKET_CHECKIN_UNDO',
        target_id: String(eventId),
        details: { rsvpId: r.rsvpId, tokenHash, email: r.email || null, name: r.name || null },
      },
    ]);

    return NextResponse.json({ ok: true, status: 'unchecked', rsvpId: r.rsvpId, ticket: { ...validation.ticket, checkedIn: false, checkedInAt: null } });
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
