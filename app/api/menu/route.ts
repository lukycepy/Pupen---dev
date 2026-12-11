import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { withSchemaCacheRetry } from '@/lib/schema-cache-retry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Veřejné menu: dnešní záznamy, jinak poslední dostupné (stale: true). Nikdy nepadá – při chybě vrací prázdný seznam. */
export async function GET() {
  try {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
    const supabase = getServerSupabase();
    const res = await withSchemaCacheRetry(supabase, () =>
      supabase
        .from('canteen_menu_cache')
        .select('venue, menu_date, items, updated_at')
        .order('menu_date', { ascending: false })
        .limit(40),
    );
    if (res.error) throw res.error;
    const rows = res.data || [];
    const todayRows = rows.filter((r) => r.menu_date === today);
    const stale = todayRows.length === 0 && rows.length > 0;
    const latest = rows[0]?.menu_date;
    const venues = stale ? rows.filter((r) => r.menu_date === latest) : todayRows;
    return NextResponse.json({ ok: true, date: stale ? latest : today, stale, venues }, { headers: { 'Cache-Control': 'public, max-age=60' } });
  } catch {
    return NextResponse.json({ ok: false, date: null, stale: false, venues: [] });
  }
}
