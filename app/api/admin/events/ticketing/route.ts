import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { getModuleVisibility } from '@/lib/site/modules-server';
import { LIFECYCLE_TRANSITIONS, loadEventTicketing, parseTicketingInput } from '@/lib/events/ticketing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message || 'Error');
  return NextResponse.json({ error: message }, { status: message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500 });
}

/** GET ?eventId= – nastavení pokročilého ticketingu akce + stav modulu. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'events', 'view');
    const eventId = String(new URL(req.url).searchParams.get('eventId') || '');
    if (!/^[0-9a-f-]{36}$/i.test(eventId)) return NextResponse.json({ error: 'BAD_EVENT' }, { status: 400 });
    const supabase = getServerSupabase();
    const [settings, moduleVisibility, waitlist] = await Promise.all([
      loadEventTicketing(supabase, eventId),
      getModuleVisibility('ticketing_pro'),
      supabase.from('rsvp').select('id', { count: 'exact', head: true }).eq('event_id', eventId).eq('status', 'waitlist'),
    ]);
    return NextResponse.json({ ok: true, settings, moduleVisibility, waitlistCount: waitlist.count || 0, transitions: LIFECYCLE_TRANSITIONS });
  } catch (e) {
    return errorResponse(e);
  }
}

/** PUT { eventId, ...nastavení } */
export async function PUT(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'events', 'edit');
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const eventId = String(body.eventId || '');
    if (!/^[0-9a-f-]{36}$/i.test(eventId)) return NextResponse.json({ error: 'BAD_EVENT' }, { status: 400 });
    const parsed = parseTicketingInput(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const supabase = getServerSupabase();
    const before = await loadEventTicketing(supabase, eventId);
    const next = parsed.row.lifecycle_status;
    if (next !== undefined && next !== before.lifecycle_status && before.lifecycle_status && next && !LIFECYCLE_TRANSITIONS[before.lifecycle_status].includes(next)) {
      return NextResponse.json({ error: 'LIFECYCLE_TRANSITION', from: before.lifecycle_status, to: next }, { status: 409 });
    }
    const up = await supabase.from('events').update(parsed.row).eq('id', eventId).select('id').maybeSingle();
    if (up.error) throw up.error;
    if (!up.data) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    await writeAdminAudit({ adminEmail: user.email, action: 'EVENT_TICKETING_UPDATE', targetId: eventId, details: { before, after: parsed.row } });
    return NextResponse.json({ ok: true, settings: await loadEventTicketing(supabase, eventId) });
  } catch (e) {
    return errorResponse(e);
  }
}
