import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { loadPeople } from '@/lib/profiles/names';
import { addPoints } from '@/lib/gamification/points';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – katalog odměn, žádosti o výměnu, poslední kudos a nejvyšší zůstatky bodů. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'gamification', 'view');
    const supabase = getServerSupabase();
    const [rewards, reds, kudos, ledger] = await Promise.all([
      supabase.from('rewards_catalog').select('*').order('sort_order').order('cost_points'),
      supabase.from('reward_redemptions').select('id, user_id, cost_points, status, note, created_at, rewards_catalog(title_cs)').order('created_at', { ascending: false }).limit(100),
      supabase.from('kudos').select('id, from_user_id, to_user_id, message, is_hidden, created_at').order('created_at', { ascending: false }).limit(50),
      supabase.from('point_ledger').select('user_id, delta').limit(20000),
    ]);
    for (const r of [rewards, reds, kudos, ledger]) if (r.error) throw r.error;
    const sums = new Map<string, number>();
    for (const l of (ledger.data || []) as Array<{ user_id: string; delta: number }>) sums.set(l.user_id, (sums.get(l.user_id) || 0) + l.delta);
    const top = [...sums.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20);
    const people = await loadPeople(supabase, [
      ...(reds.data || []).map((r) => r.user_id),
      ...(kudos.data || []).flatMap((k) => [k.from_user_id, k.to_user_id]),
      ...top.map(([id]) => id),
    ]);
    const nm = (id: string) => people.get(id)?.name || '—';
    return NextResponse.json({
      ok: true,
      rewards: rewards.data || [],
      redemptions: (reds.data || []).map((r) => ({ ...r, user_name: nm(r.user_id) })),
      kudos: (kudos.data || []).map((k) => ({ ...k, from_name: nm(k.from_user_id), to_name: nm(k.to_user_id) })),
      top: top.map(([id, points]) => ({ id, name: nm(id), points })),
    });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: 'adjust' | 'reward_save' | 'reward_delete' | 'redemption_decide' | 'kudos_hide', ... } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'gamification', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const supabase = getServerSupabase();
    const actor = user.email || null;
    const audit = (a: string, id: string, details?: unknown) => writeAdminAudit({ adminEmail: actor, action: `GAMIFICATION:${a}`, targetId: id, details });

    if (b.action === 'adjust') {
      const delta = Math.trunc(Number(b.delta));
      const reason = String(b.reason || '').trim().slice(0, 300);
      if (!isUuid(b.userId) || !delta || Math.abs(delta) > 100000 || reason.length < 2) return badRequest('INVALID_INPUT');
      await addPoints({ userId: b.userId, delta, reason, refType: 'admin', byEmail: actor }, supabase);
      await audit('adjust', b.userId, { delta, reason });
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'reward_save') {
      const cost = Math.trunc(Number(b.cost_points));
      const title = String(b.title_cs || '').trim().slice(0, 200);
      if (!title || !(cost > 0)) return badRequest('INVALID_INPUT');
      const row = {
        title_cs: title,
        title_en: String(b.title_en || '').trim().slice(0, 200) || null,
        description_cs: String(b.description_cs || '').slice(0, 1000),
        description_en: String(b.description_en || '').slice(0, 1000) || null,
        cost_points: cost,
        stock: b.stock === null || b.stock === '' || b.stock === undefined ? null : Math.max(0, Math.trunc(Number(b.stock))),
        is_active: b.is_active !== false,
        sort_order: Math.trunc(Number(b.sort_order) || 0),
        updated_at: new Date().toISOString(),
      };
      const res = isUuid(b.id)
        ? await supabase.from('rewards_catalog').update(row).eq('id', b.id).select('id').single()
        : await supabase.from('rewards_catalog').insert([row]).select('id').single();
      if (res.error) throw res.error;
      await audit('reward_save', res.data.id, row);
      return NextResponse.json({ ok: true, id: res.data.id });
    }
    if (b.action === 'reward_delete') {
      if (!isUuid(b.id)) return badRequest('INVALID_INPUT');
      const del = await supabase.from('rewards_catalog').delete().eq('id', b.id);
      if (del.error) {
        // má historii výměn → jen deaktivovat
        await supabase.from('rewards_catalog').update({ is_active: false }).eq('id', b.id);
      }
      await audit('reward_delete', b.id);
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'redemption_decide') {
      const status = String(b.status);
      if (!isUuid(b.id) || !['approved', 'fulfilled', 'rejected'].includes(status)) return badRequest('INVALID_INPUT');
      const cur = await supabase.from('reward_redemptions').select('id, user_id, reward_id, cost_points, status').eq('id', b.id).maybeSingle();
      if (cur.error) throw cur.error;
      if (!cur.data) throw new Error('NOT_FOUND');
      if (['rejected', 'cancelled', 'fulfilled'].includes(cur.data.status)) return NextResponse.json({ error: 'ALREADY_DECIDED' }, { status: 409 });
      const upd = await supabase
        .from('reward_redemptions')
        .update({ status, note: String(b.note || '').slice(0, 500) || null, decided_at: new Date().toISOString(), decided_by_email: actor, updated_at: new Date().toISOString() })
        .eq('id', b.id)
        .eq('status', cur.data.status)
        .select('id');
      if (upd.error) throw upd.error;
      if (upd.data?.length && status === 'rejected') {
        await addPoints({ userId: cur.data.user_id, delta: cur.data.cost_points, reason: 'Vrácení bodů – výměna zamítnuta', refType: 'redemption', refId: cur.data.id, byEmail: actor }, supabase);
        const st = await supabase.from('rewards_catalog').select('stock').eq('id', cur.data.reward_id).maybeSingle();
        if (st.data && st.data.stock !== null) await supabase.from('rewards_catalog').update({ stock: Number(st.data.stock) + 1 }).eq('id', cur.data.reward_id);
      }
      await audit('redemption_decide', b.id, { status });
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'kudos_hide') {
      if (!isUuid(b.id)) return badRequest('INVALID_INPUT');
      const upd = await supabase.from('kudos').update({ is_hidden: b.hidden !== false }).eq('id', b.id);
      if (upd.error) throw upd.error;
      await audit('kudos_hide', b.id);
      return NextResponse.json({ ok: true });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
