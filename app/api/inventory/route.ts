import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { CATALOG_COLUMNS, type CatalogItem } from '@/lib/inventory';
import { loadInvConfig } from '@/lib/inventory-server';
import { getModuleAccess } from '@/lib/public-content';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';
import type { SiteModule } from '@/lib/content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Veřejný katalog půjčovny (INV-002/037) s volnými kusy v termínu (INV-003) a obsazeností položky (?item=).
 * Vědomá výjimka z pravidla 7: service role bez přihlášení, ven jdou jen veřejné sloupce a termíny bez jmen.
 */
export async function GET(req: Request) {
  if (!rateLimit(`inventory:${getClientIp(req.headers) ?? 'unknown'}`, 120, 60_000).ok) return jsonError('rate_limited', 429);
  try {
    if ((await getModuleAccess('inventory' as SiteModule)) !== 'ok') return jsonError('not_found', 404);
    const url = new URL(req.url);
    const supabase = getServerSupabase();

    const itemId = url.searchParams.get('item');
    if (itemId) {
      if (!uuidSchema.safeParse(itemId).success) return jsonError('invalid_input', 400);
      const { data, error } = await supabase
        .from('inv_loan_items')
        .select('qty, inv_loans!inner(starts_at, ends_at, status), inv_items!inner(is_public)')
        .eq('item_id', itemId)
        .eq('inv_items.is_public', true)
        .in('inv_loans.status', ['requested', 'approved', 'issued'])
        .gte('inv_loans.ends_at', new Date().toISOString())
        .limit(200);
      if (error) throw error;
      const busy = (data ?? []).map((r) => {
        const l = r.inv_loans as unknown as { starts_at: string; ends_at: string };
        return { from: l.starts_at, to: l.ends_at, qty: r.qty as number };
      });
      return NextResponse.json({ busy: busy.sort((a, b) => a.from.localeCompare(b.from)) }, { headers: NO_STORE_HEADERS });
    }

    const from = Date.parse(url.searchParams.get('from') ?? '');
    const to = Date.parse(url.searchParams.get('to') ?? '');
    const { data, error } = await supabase.from('inv_items').select(CATALOG_COLUMNS).eq('is_public', true).eq('status', 'available').not('category', 'in', '(consumable,key)').order('name').limit(300);
    if (error) throw error;
    const ranged = Number.isFinite(from) && Number.isFinite(to) && to > from;
    const items = await Promise.all(
      ((data ?? []) as unknown as CatalogItem[]).map(async (item) => {
        if (!ranged) return { ...item, available: null };
        const res = await supabase.rpc('inv_available', { p_item: item.id, p_from: new Date(from).toISOString(), p_to: new Date(to).toISOString() });
        if (res.error) throw res.error;
        return { ...item, available: Number(res.data ?? 0) };
      }),
    );
    const full = await loadInvConfig();
    const config = { opening_hours_cs: full.opening_hours_cs, opening_hours_en: full.opening_hours_en, pickup_location: full.pickup_location };
    return NextResponse.json({ items, config }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[inventory]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
