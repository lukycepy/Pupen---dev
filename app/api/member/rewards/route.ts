import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { isUuid, routeError } from '@/lib/http/route-error';
import { getPointsBalance, addPoints } from '@/lib/gamification/points';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – body, posledních 30 pohybů, katalog odměn a moje výměny. */
export async function GET(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'gamifikace');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user } = await requireMember(req);
    const supabase = getServerSupabase();
    const [balance, ledger, catalog, reds] = await Promise.all([
      getPointsBalance(user.id, supabase),
      supabase.from('point_ledger').select('id, delta, reason, created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(30),
      supabase.from('rewards_catalog').select('id, title_cs, title_en, description_cs, description_en, cost_points, stock').eq('is_active', true).order('sort_order').order('cost_points'),
      supabase.from('reward_redemptions').select('id, reward_id, cost_points, status, created_at, rewards_catalog(title_cs, title_en)').eq('user_id', user.id).order('created_at', { ascending: false }).limit(30),
    ]);
    for (const r of [ledger, catalog, reds]) if (r.error) throw r.error;
    return NextResponse.json({ ok: true, balance, ledger: ledger.data || [], catalog: catalog.data || [], redemptions: reds.data || [] });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: 'redeem', rewardId } | { action: 'cancel', redemptionId } */
export async function POST(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'gamifikace');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user } = await requireMember(req);
    const ro = await readOnlyGuardResponse(req);
    if (ro) return ro;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const supabase = getServerSupabase();
    if (body.action === 'redeem') {
      if (!isUuid(body.rewardId)) return NextResponse.json({ error: 'INVALID_REWARD' }, { status: 400 });
      const r = await supabase.rpc('redeem_reward', { p_user_id: user.id, p_reward_id: body.rewardId });
      if (r.error) throw r.error;
      return NextResponse.json({ ok: true, id: r.data });
    }
    if (body.action === 'cancel') {
      if (!isUuid(body.redemptionId)) return NextResponse.json({ error: 'INVALID_REDEMPTION' }, { status: 400 });
      const cur = await supabase.from('reward_redemptions').select('id, reward_id, cost_points, status').eq('id', body.redemptionId).eq('user_id', user.id).maybeSingle();
      if (cur.error) throw cur.error;
      if (!cur.data) throw new Error('NOT_FOUND');
      if (cur.data.status !== 'requested') return NextResponse.json({ error: 'NOT_CANCELLABLE' }, { status: 409 });
      const upd = await supabase.from('reward_redemptions').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', cur.data.id).eq('status', 'requested').select('id');
      if (upd.error) throw upd.error;
      if (upd.data?.length) {
        await addPoints({ userId: user.id, delta: cur.data.cost_points, reason: 'Storno výměny odměny', refType: 'redemption', refId: cur.data.id }, supabase);
        const st = await supabase.from('rewards_catalog').select('stock').eq('id', cur.data.reward_id).maybeSingle();
        if (st.data && st.data.stock !== null) await supabase.from('rewards_catalog').update({ stock: Number(st.data.stock) + 1 }).eq('id', cur.data.reward_id);
      }
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'INVALID_ACTION' }, { status: 400 });
  } catch (e) {
    return routeError(e);
  }
}
