import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { createNotification } from '@/lib/notifications/server';
import { INVENTORY_CATEGORIES, INVENTORY_STATUSES, reservedQty, todayIso } from '@/lib/ops/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clip = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n) || null;
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'inventory', 'view');
    const sb = getServerSupabase();
    // výpůjčky po termínu se označí automaticky
    await sb.from('inventory_loans').update({ status: 'overdue' }).eq('status', 'borrowed').lt('date_to', todayIso());
    const [items, loans] = await Promise.all([
      sb.from('inventory_items').select('*').order('category').order('name'),
      sb.from('inventory_loans').select('*, borrower:profiles!inventory_loans_borrower_user_id_fkey(full_name, email)').order('date_from', { ascending: false }).limit(500),
    ]);
    if (items.error) throw items.error;
    let loanRows: any[] = loans.data || [];
    if (loans.error) {
      // fallback bez joinu na profil
      const l2 = await sb.from('inventory_loans').select('*').order('date_from', { ascending: false }).limit(500);
      if (l2.error) throw l2.error;
      loanRows = l2.data || [];
    }
    return NextResponse.json({ ok: true, items: items.data || [], loans: loanRows });
  } catch (e) {
    return routeError(e);
  }
}

export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'inventory', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, any>;
    const sb = getServerSupabase();
    const action = String(b.action || '');
    const id = isUuid(b.id) ? b.id : null;
    const audit = () => writeAdminAudit({ adminEmail: user.email, action: `INVENTORY:${action}`, targetId: id || '' });
    const ok = async () => { await audit(); return NextResponse.json({ ok: true }); };

    if (action === 'item_save') {
      const name = clip(b.name, 200);
      const category = String(b.category || 'other');
      const status = String(b.status || 'ok');
      const qty = Math.trunc(Number(b.total_qty));
      if (!name || !(INVENTORY_CATEGORIES as readonly string[]).includes(category) || !(INVENTORY_STATUSES as readonly string[]).includes(status) || !(qty >= 0)) return badRequest('INVALID_INPUT');
      const row = { name, category, status, total_qty: qty, inventory_number: clip(b.inventory_number, 60), location: clip(b.location, 120), note: clip(b.note, 1000), updated_at: new Date().toISOString() };
      const r = id ? await sb.from('inventory_items').update(row).eq('id', id) : await sb.from('inventory_items').insert(row);
      if (r.error) throw r.error;
      return await ok();
    }
    if (action === 'item_delete') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from('inventory_items').delete().eq('id', id);
      if (r.error) throw r.error;
      return await ok();
    }
    if (action === 'stocktake') {
      // rychlá inventura: [{id, total_qty, status}]
      const list = Array.isArray(b.rows) ? b.rows.slice(0, 500) : [];
      for (const x of list) {
        if (!isUuid(x?.id) || !(INVENTORY_STATUSES as readonly string[]).includes(String(x.status)) || !(Math.trunc(Number(x.total_qty)) >= 0)) return badRequest('INVALID_INPUT');
      }
      for (const x of list) {
        const r = await sb.from('inventory_items').update({ total_qty: Math.trunc(Number(x.total_qty)), status: x.status, updated_at: new Date().toISOString() }).eq('id', x.id);
        if (r.error) throw r.error;
      }
      return await ok();
    }
    if (action === 'loan_create') {
      const itemId = isUuid(b.item_id) ? b.item_id : null;
      const qty = Math.trunc(Number(b.qty));
      if (!itemId || !(qty > 0) || !isDate(b.date_from) || !isDate(b.date_to) || b.date_to < b.date_from) return badRequest('INVALID_INPUT');
      const name = clip(b.borrower_name, 120);
      if (!name) return badRequest('INVALID_INPUT');
      const r = await sb.from('inventory_loans').insert({ item_id: itemId, qty, date_from: b.date_from, date_to: b.date_to, borrower_name: name, borrower_contact: clip(b.borrower_contact, 120), purpose: clip(b.purpose, 300), status: 'requested' });
      if (r.error) throw r.error;
      return await ok();
    }
    if (action === 'loan_status') {
      const status = String(b.status || '');
      if (!id || !['borrowed', 'returned', 'rejected', 'requested'].includes(status)) return badRequest('INVALID_INPUT');
      const cur = await sb.from('inventory_loans').select('*').eq('id', id).maybeSingle();
      if (cur.error) throw cur.error;
      if (!cur.data) return badRequest('NOT_FOUND');
      const patch: Record<string, unknown> = { status };
      if (status === 'borrowed') {
        const [it, all] = await Promise.all([
          sb.from('inventory_items').select('total_qty, status').eq('id', cur.data.item_id).maybeSingle(),
          sb.from('inventory_loans').select('id, item_id, qty, status, date_from, date_to').eq('item_id', cur.data.item_id).in('status', ['borrowed', 'overdue']),
        ]);
        if (it.error) throw it.error;
        if (all.error) throw all.error;
        if (!it.data || it.data.status === 'retired' || it.data.status === 'missing') return badRequest('ITEM_UNAVAILABLE');
        const taken = reservedQty((all.data || []) as any[], cur.data.item_id, cur.data.date_from, cur.data.date_to, id);
        if (taken + cur.data.qty > it.data.total_qty) return badRequest('NOT_ENOUGH_AVAILABLE');
        if (cur.data.date_to < todayIso()) patch.status = 'overdue';
      }
      if (status === 'returned') {
        patch.returned_at = new Date().toISOString();
        patch.return_note = clip(b.return_note, 1000);
      }
      const r = await sb.from('inventory_loans').update(patch).eq('id', id);
      if (r.error) throw r.error;
      if (cur.data.borrower_user_id && cur.data.status !== patch.status) {
        const finalStatus = String(patch.status);
        const it = await sb.from('inventory_items').select('name').eq('id', cur.data.item_id).maybeSingle();
        const name = it.data?.name || 'majetek';
        const label: Record<string, string> = { borrowed: 'vydána', overdue: 'vydána (po termínu)', returned: 'vrácena', rejected: 'zamítnuta', requested: 'vrácena do stavu žádosti' };
        await createNotification({
          userId: cur.data.borrower_user_id,
          type: finalStatus === 'overdue' ? 'loan_overdue' : 'loan_status',
          title: `Výpůjčka ${label[finalStatus] || finalStatus}: ${name}`,
          body: `${cur.data.qty}× ${name}, ${cur.data.date_from} – ${cur.data.date_to}`,
          linkUrl: '/cs/clen#inventory',
          dedupeKey: `loan_status:${id}:${finalStatus}:${Date.now()}`,
        });
      }
      return await ok();
    }
    if (action === 'loan_delete') {
      if (!id) return badRequest('INVALID_ID');
      const r = await sb.from('inventory_loans').delete().eq('id', id);
      if (r.error) throw r.error;
      return await ok();
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
