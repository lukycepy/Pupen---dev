import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { CANTEEN_CONSENTS, CANTEEN_SOURCE_TYPES, parseDishText } from '@/lib/canteen/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clip = (v: unknown, n: number) => {
  const s = String(v ?? '').trim().slice(0, n);
  return s || null;
};

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'canteen', 'view');
    const sb = getServerSupabase();
    const [state, venues, rows] = await Promise.all([
      sb.from('canteen_sync_state').select('*').eq('id', 1).maybeSingle(),
      sb.from('canteen_venues').select('*').order('sort_order').order('name'),
      sb.from('canteen_menu_cache').select('*').order('menu_date', { ascending: false }).order('venue').limit(100),
    ]);
    if (venues.error) throw venues.error;
    if (rows.error) throw rows.error;
    return NextResponse.json({ ok: true, state: state.data || null, venues: venues.data || [], rows: rows.data || [] });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: 'save' | 'delete' | 'set_state' | 'clear_pause' | 'venue_save' | 'venue_delete', ... } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'canteen', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sb = getServerSupabase();
    const audit = (action: string, targetId?: unknown) => writeAdminAudit({ adminEmail: user.email, action: `CANTEEN:${action}`, targetId: targetId as string });
    const now = new Date().toISOString();

    if (b.action === 'set_state') {
      const patch: Record<string, unknown> = { updated_at: now };
      for (const k of ['public_enabled', 'food_czu_enabled', 'menicka_email_enabled']) if (typeof b[k] === 'boolean') patch[k] = b[k];
      const r = await sb.from('canteen_sync_state').update(patch).eq('id', 1);
      if (r.error) throw r.error;
      await audit('set_state', JSON.stringify(patch).slice(0, 200));
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'clear_pause') {
      const r = await sb.from('canteen_sync_state').update({ paused_until: null, last_error: null, updated_at: now }).eq('id', 1);
      if (r.error) throw r.error;
      await audit('clear_pause');
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'venue_delete') {
      if (!isUuid(b.id)) return badRequest('INVALID_INPUT');
      const r = await sb.from('canteen_venues').delete().eq('id', b.id);
      if (r.error) throw r.error;
      await audit('venue_delete', b.id);
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'venue_save') {
      const name = clip(b.name, 120);
      const sourceType = String(b.source_type || 'manual');
      const consent = String(b.consent_status || 'pending');
      if (!name || !CANTEEN_SOURCE_TYPES.includes(sourceType as never) || !CANTEEN_CONSENTS.includes(consent as never)) return badRequest('INVALID_INPUT');
      const sourceUrl = clip(b.source_url, 500);
      if (sourceUrl && !/^https:\/\//i.test(sourceUrl)) return badRequest('INVALID_INPUT');
      const row = {
        name,
        operator_name: clip(b.operator_name, 160),
        source_type: sourceType,
        external_id: clip(b.external_id, 80),
        match_name: clip(b.match_name, 160),
        source_url: sourceUrl,
        consent_status: consent,
        consent_note: clip(b.consent_note, 500),
        is_active: b.is_active !== false,
        sort_order: Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0,
        opening_hours: clip(b.opening_hours, 200),
        updated_at: now,
      };
      const r = isUuid(b.id)
        ? await sb.from('canteen_venues').update(row).eq('id', b.id).select('id').single()
        : await sb.from('canteen_venues').insert([row]).select('id').single();
      if (r.error) throw r.error;
      await audit('venue_save', r.data.id);
      return NextResponse.json({ ok: true, id: r.data.id });
    }
    if (b.action === 'delete') {
      if (!isUuid(b.id)) return badRequest('INVALID_INPUT');
      const del = await sb.from('canteen_menu_cache').delete().eq('id', b.id);
      if (del.error) throw del.error;
      await audit('delete', b.id);
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'save') {
      const menuDate = String(b.menu_date || '');
      if (!isUuid(b.venue_id) || !/^\d{4}-\d{2}-\d{2}$/.test(menuDate)) return badRequest('INVALID_INPUT');
      const v = await sb.from('canteen_venues').select('id, name, operator_name').eq('id', b.venue_id).maybeSingle();
      if (v.error || !v.data) return badRequest('INVALID_INPUT');
      const items = parseDishText(String(b.text || ''));
      if (!items.length) return badRequest('INVALID_INPUT');
      const res = await sb
        .from('canteen_menu_cache')
        .upsert(
          { menu_date: menuDate, venue: v.data.name, venue_id: v.data.id, items, source: 'manual', source_label: v.data.operator_name || v.data.name, fetched_at: now, updated_at: now, updated_by_email: user.email || null },
          { onConflict: 'menu_date,venue' },
        )
        .select('id')
        .single();
      if (res.error) throw res.error;
      await audit('save', res.data.id);
      return NextResponse.json({ ok: true, id: res.data.id });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
