import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { outQty } from '@/lib/ops/inventory';
import { moduleApiGuard } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** GET – dostupné vybavení a moje výpůjčky. */
export async function GET(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'pujcovna');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user } = await requireMember(req);
    const sb = getServerSupabase();
    const [items, active, mine] = await Promise.all([
      sb.from('inventory_items').select('id, name, category, location, total_qty, status, note').in('status', ['ok', 'damaged']).order('category').order('name'),
      sb.from('inventory_loans').select('item_id, qty, status, date_from, date_to').in('status', ['borrowed', 'overdue']),
      sb.from('inventory_loans').select('id, item_id, qty, date_from, date_to, purpose, status, return_note').eq('borrower_user_id', user.id).order('created_at', { ascending: false }).limit(50),
    ]);
    for (const x of [items, active, mine]) if (x.error) throw x.error;
    const list = (items.data || []).map((i) => ({ ...i, available: Math.max(0, i.total_qty - outQty((active.data || []) as any[], i.id)) }));
    return NextResponse.json({ ok: true, items: list, loans: mine.data || [] });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { item_id, qty, date_from, date_to, purpose } – žádost o výpůjčku. */
export async function POST(req: Request) {
  const moduleBlocked = await moduleApiGuard(req, 'pujcovna');
  if (moduleBlocked) return moduleBlocked;

  try {
    const { user, profile } = await requireMember(req);
    const b = (await req.json().catch(() => ({}))) as Record<string, any>;
    const qty = Math.trunc(Number(b.qty));
    if (!isUuid(b.item_id) || !(qty > 0) || !isDate(b.date_from) || !isDate(b.date_to) || b.date_to < b.date_from) return badRequest('INVALID_INPUT');
    const sb = getServerSupabase();
    const it = await sb.from('inventory_items').select('id, total_qty, status').eq('id', b.item_id).maybeSingle();
    if (it.error) throw it.error;
    if (!it.data || !['ok', 'damaged'].includes(it.data.status) || qty > it.data.total_qty) return badRequest('ITEM_UNAVAILABLE');
    const p = profile as unknown as Record<string, any>;
    const r = await sb.from('inventory_loans').insert({
      item_id: b.item_id, qty, date_from: b.date_from, date_to: b.date_to,
      purpose: String(b.purpose ?? '').trim().slice(0, 300) || null,
      borrower_user_id: user.id, borrower_name: p?.full_name ?? null, borrower_contact: user.email ?? null, status: 'requested',
    });
    if (r.error) throw r.error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
