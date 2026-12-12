import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { routeError } from '@/lib/http/route-error';
import type { MerchItemRow, MerchVariantRow } from '@/lib/merch';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/merch – veřejný katalog (aktivní produkty a varianty se skladem). */
export async function GET(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'eshop');
  if (moduleBlocked) return moduleBlocked;

  try {
    const supabase = getServerSupabase();
    const items = await supabase
      .from('merch_items')
      .select('id, name_cs, name_en, description_cs, description_en, price_czk, image_url, category, sort_order')
      .eq('active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (items.error) throw items.error;
    const ids = (items.data || []).map((i) => i.id);
    const variants = ids.length
      ? await supabase.from('merch_variants').select('id, item_id, size, color, stock_qty, sort_order').in('item_id', ids).eq('active', true).order('sort_order', { ascending: true })
      : { data: [], error: null };
    if (variants.error) throw variants.error;
    const byItem = new Map<string, Array<Pick<MerchVariantRow, 'id' | 'size' | 'color' | 'stock_qty'>>>();
    for (const v of (variants.data || []) as MerchVariantRow[]) {
      const list = byItem.get(v.item_id) || [];
      list.push({ id: v.id, size: v.size, color: v.color, stock_qty: v.stock_qty });
      byItem.set(v.item_id, list);
    }
    const out = ((items.data || []) as MerchItemRow[])
      .map((i) => ({ ...i, price_czk: Number(i.price_czk), variants: byItem.get(i.id) || [] }))
      .filter((i) => i.variants.length > 0);
    return NextResponse.json({ ok: true, items: out }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}
