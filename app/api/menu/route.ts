import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { withSchemaCacheRetry } from '@/lib/schema-cache-retry';
import { isPragueWeekend, pragueToday } from '@/lib/canteen/prague';
import { normalizeDishes } from '@/lib/canteen/types';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const OFF = { enabled: false, venues: [] as unknown[] };

/** Veřejné menu: jen z DB (0 externích dotazů), jen dnešní datum, jen když správce zapnul `public_enabled`. */
export async function GET(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'menza');
  if (moduleBlocked) return moduleBlocked;

  try {
    const supabase = getServerSupabase();
    const st = await withSchemaCacheRetry(supabase, () => supabase.from('canteen_sync_state').select('public_enabled').eq('id', 1).maybeSingle());
    if (st.error || !st.data?.public_enabled) return NextResponse.json(OFF, { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300' } });
    if (new URL(req.url).searchParams.get('probe')) return NextResponse.json({ enabled: true }, { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300' } });

    const today = pragueToday();
    const weekend = isPragueWeekend();
    const [vr, mr] = await Promise.all([
      supabase
        .from('canteen_venues')
        .select('id, name, operator_name, source_url, opening_hours')
        .eq('is_active', true)
        .in('consent_status', ['approved', 'manual_only'])
        .order('sort_order')
        .order('name'),
      supabase.from('canteen_menu_cache').select('venue_id, items, source, source_label, updated_at, fetched_at').eq('menu_date', today).not('venue_id', 'is', null),
    ]);
    if (vr.error || mr.error) throw vr.error || mr.error;
    const menus = new Map<string, { items: unknown; source: string; updated_at: string; fetched_at: string | null }>();
    for (const m of mr.data || []) {
      // O víkendu se zobrazí jen ručně zadané menu.
      if (weekend && m.source !== 'manual') continue;
      menus.set(String(m.venue_id), m);
    }
    const venues = (vr.data || []).map((v) => {
      const m = menus.get(String(v.id));
      return {
        id: v.id,
        name: v.name,
        operator_name: v.operator_name || v.name,
        source_url: v.source_url,
        opening_hours: v.opening_hours,
        has_menu: !!m,
        items: m ? normalizeDishes(m.items) : [],
        updated_at: m ? m.fetched_at || m.updated_at : null,
      };
    });
    const hasAny = venues.some((v) => v.has_menu);
    return NextResponse.json(
      { enabled: true, date: today, weekend, closed: weekend && !hasAny, venues: weekend && !hasAny ? [] : venues },
      { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=900' } },
    );
  } catch {
    return NextResponse.json(OFF);
  }
}
