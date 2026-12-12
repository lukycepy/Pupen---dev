import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { SPONSOR_TIERS } from '@/lib/events/live';
import { CLOAKROOM_STATUSES, cloakroomStatusPatch, issueCloakroomTicket, parseCloakroomScan, type CloakroomStatus } from '@/lib/events/cloakroom';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clip = (v: unknown, n: number) => {
  const s = String(v ?? '').trim().slice(0, n);
  return s || null;
};
const int = (v: unknown) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);
/** ISO s offsetem se bere tak, jak je; "YYYY-MM-DDTHH:mm" (datetime-local) se čte jako čas Europe/Prague. */
const date = (v: unknown) => {
  const raw = String(v ?? '').trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
    const asUtc = new Date(`${raw}${raw.length === 16 ? ':00' : ''}Z`);
    if (Number.isNaN(asUtc.getTime())) return null;
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Prague', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(asUtc);
    const g = (t: string) => Number(parts.find((x) => x.type === t)?.value);
    const pragueAsUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
    return new Date(asUtc.getTime() - (pragueAsUtc - asUtc.getTime())).toISOString();
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const httpUrl = (v: unknown) => {
  const s = clip(v, 500);
  return s && /^(https?:\/\/|\/)/i.test(s) ? s : null;
};

/** GET bez parametrů = seznam akcí; GET ?event=<uuid> = data všech sekcí. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'event_live', 'view');
    const sb = getServerSupabase();
    const id = new URL(req.url).searchParams.get('event');
    if (!id) {
      const r = await sb.from('events').select('id, title, date').order('date', { ascending: false }).limit(100);
      if (r.error) throw r.error;
      return NextResponse.json({ ok: true, events: r.data || [] });
    }
    if (!isUuid(id)) return badRequest('INVALID_ID');
    const [ev, sch, pr, sp, ph] = await Promise.all([
      sb.from('events').select('id, wall_enabled').eq('id', id).maybeSingle(),
      sb.from('event_schedule_items').select('*').eq('event_id', id).order('starts_at').order('sort_order'),
      sb.from('event_raffle_prizes').select('*').eq('event_id', id).order('sort_order').order('created_at'),
      sb.from('event_sponsors').select('*').eq('event_id', id).order('sort_order').order('created_at'),
      sb.from('event_wall_photos').select('*').eq('event_id', id).order('created_at', { ascending: false }).limit(200),
    ]);
    for (const x of [ev, sch, pr, sp, ph]) if (x.error) throw x.error;
    // Šatna: chybějící migrace nesmí shodit ostatní sekce.
    const [cf, ck] = await Promise.all([
      sb.from('events').select('cloakroom_enabled').eq('id', id).maybeSingle(),
      sb.from('event_cloakroom_tickets').select('id, ticket_number, holder_name, status, created_at, checked_in_at, returned_at').eq('event_id', id).order('ticket_number', { ascending: false }).limit(2000),
    ]);
    return NextResponse.json({
      ok: true, wall_enabled: !!ev.data?.wall_enabled, schedule: sch.data || [], prizes: pr.data || [], sponsors: sp.data || [], photos: ph.data || [],
      cloakroom_enabled: !cf.error && !!(cf.data as { cloakroom_enabled?: boolean } | null)?.cloakroom_enabled,
      cloakroom: ck.error ? [] : ck.data || [],
    });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action, event_id?, id?, ... } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'event_live', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sb = getServerSupabase();
    const action = String(b.action || '');
    const id = typeof b.id === 'string' && isUuid(b.id) ? b.id : null;
    const eventId = typeof b.event_id === 'string' && isUuid(b.event_id) ? b.event_id : null;
    const audit = (extra?: string) => writeAdminAudit({ adminEmail: user.email, action: `EVENT_LIVE:${action}`, targetId: id || eventId || extra || '' });
    const save = async (table: string, row: Record<string, unknown>) => {
      const r = id ? await sb.from(table).update(row).eq('id', id) : await sb.from(table).insert({ ...row, event_id: eventId });
      if (r.error) throw r.error;
      await audit();
      return NextResponse.json({ ok: true });
    };
    const DEL: Record<string, string> = { schedule_delete: 'event_schedule_items', prize_delete: 'event_raffle_prizes', sponsor_delete: 'event_sponsors', photo_delete: 'event_wall_photos' };

    if (DEL[action]) {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from(DEL[action]).delete().eq('id', id);
      if (r.error) throw r.error;
      await audit();
      return NextResponse.json({ ok: true });
    }
    if (action === 'wall_toggle') {
      if (!eventId) return badRequest('INVALID_ID');
      const r = await sb.from('events').update({ wall_enabled: !!b.enabled }).eq('id', eventId);
      if (r.error) throw r.error;
      await audit();
      return NextResponse.json({ ok: true });
    }
    if (action === 'photo_moderate') {
      const status = String(b.status || '');
      if (!id || !['approved', 'rejected', 'pending'].includes(status)) return badRequest('INVALID_INPUT');
      const r = await sb.from('event_wall_photos').update({ status }).eq('id', id);
      if (r.error) throw r.error;
      await audit(status);
      return NextResponse.json({ ok: true });
    }
    if (action === 'cloakroom_toggle') {
      if (!eventId) return badRequest('INVALID_ID');
      const r = await sb.from('events').update({ cloakroom_enabled: !!b.enabled }).eq('id', eventId);
      if (r.error) throw r.error;
      await audit(b.enabled ? 'on' : 'off');
      return NextResponse.json({ ok: true });
    }
    if (action === 'cloakroom_issue') {
      if (!eventId) return badRequest('INVALID_ID');
      const t = await issueCloakroomTicket(eventId, clip(b.holder_name, 80));
      const r = await sb.from('event_cloakroom_tickets').update(cloakroomStatusPatch('stored', user.email || null)).eq('id', t.id);
      if (r.error) throw r.error;
      await audit(String(t.ticket_number));
      return NextResponse.json({ ok: true, ticket_number: t.ticket_number });
    }
    if (action === 'cloakroom_set') {
      const status = String(b.status || '') as CloakroomStatus;
      if (!(CLOAKROOM_STATUSES as readonly string[]).includes(status)) return badRequest('INVALID_INPUT');
      let q = sb.from('event_cloakroom_tickets').select('id, ticket_number, status, event_id');
      const scanned = parseCloakroomScan(b.scan);
      const num = Number(String(b.scan ?? b.number ?? '').trim());
      if (id) q = q.eq('id', id);
      else if (scanned) q = q.eq('token', scanned);
      else if (eventId && Number.isInteger(num) && num > 0) q = q.eq('event_id', eventId).eq('ticket_number', num);
      else return badRequest('INVALID_INPUT');
      const found = await q.maybeSingle();
      if (found.error) throw found.error;
      const row = found.data as { id: string; ticket_number: number; status: string; event_id: string } | null;
      if (!row || (eventId && row.event_id !== eventId)) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
      const r = await sb.from('event_cloakroom_tickets').update(cloakroomStatusPatch(status, user.email || null)).eq('id', row.id);
      if (r.error) throw r.error;
      await writeAdminAudit({ adminEmail: user.email, action: `EVENT_LIVE:cloakroom_${status}`, targetId: row.id });
      return NextResponse.json({ ok: true, ticket_number: row.ticket_number, previous_status: row.status, status });
    }
    if (!id && !eventId) return badRequest('INVALID_ID');
    if (action === 'schedule_save') {
      const starts = date(b.starts_at);
      const title = clip(b.title_cs, 200);
      if (!starts || !title) return badRequest('INVALID_INPUT');
      return await save('event_schedule_items', { starts_at: starts, ends_at: date(b.ends_at), title_cs: title, title_en: clip(b.title_en, 200), stage: clip(b.stage, 80), description: clip(b.description, 1000), sort_order: int(b.sort_order) });
    }
    if (action === 'prize_save') {
      const name = clip(b.prize_name, 200);
      const status = String(b.status || 'pending');
      if (!name || !['pending', 'drawn', 'claimed'].includes(status)) return badRequest('INVALID_INPUT');
      const win = clip(b.winning_ticket_number, 40);
      // zadání výherního čísla = vylosováno; smazání čísla = zpět na pending
      const st = !win ? 'pending' : status === 'pending' ? 'drawn' : status;
      return await save('event_raffle_prizes', { prize_name: name, donor: clip(b.donor, 200), winning_ticket_number: win, status: st, sort_order: int(b.sort_order) });
    }
    if (action === 'sponsor_save') {
      const name = clip(b.name, 200);
      const tier = String(b.tier || 'partner');
      if (!name || !(SPONSOR_TIERS as readonly string[]).includes(tier)) return badRequest('INVALID_INPUT');
      return await save('event_sponsors', { name, tier, logo_url: httpUrl(b.logo_url), website_url: httpUrl(b.website_url), sort_order: int(b.sort_order) });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
