import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { INV_CONFIG_KEY, loadInvConfig, loadLoans, loanErrorCode } from '@/lib/inventory-server';
import { isValidIban } from '@/lib/spayd';
import { getServerSupabase } from '@/lib/supabase-server';
import { actionSchema } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'inventory', 'view');
    const supabase = getServerSupabase();
    const [items, log, wishlist, events, loans, config] = await Promise.all([
      supabase.from('inv_items').select('*').order('name').limit(2000),
      supabase.from('inv_log').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('inv_wishlist').select('*').order('done').order('created_at', { ascending: false }),
      supabase.from('events').select('id, title, starts_at').gte('starts_at', new Date(Date.now() - 30 * 86_400_000).toISOString()).order('starts_at').limit(100),
      loadLoans(),
      loadInvConfig(),
    ]);
    for (const r of [items, log, wishlist]) if (r.error) throw r.error;
    return NextResponse.json({ items: items.data, log: log.data, wishlist: wishlist.data, events: events.data ?? [], loans, config }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/inventory');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'inventory', 'edit');
    const parsed = actionSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const supabase = getServerSupabase();
    const fail = (error: unknown) => {
      if (error) throw error;
    };
    let target = 'id' in body ? (body.id ?? null) : null;

    if (body.action === 'save_item') {
      const res = body.id ? await supabase.from('inv_items').update(body.item).eq('id', body.id).select('id').single() : await supabase.from('inv_items').insert(body.item).select('id').single();
      fail(res.error);
      target = res.data!.id as string;
    } else if (body.action === 'stock') {
      const res = await supabase.rpc('inv_stock_move', { p_item: body.id, p_delta: body.delta });
      fail(res.error);
      if (res.data === null) return jsonError('invalid_input', 409);
      fail((await supabase.from('inv_log').insert({ item_id: body.id, kind: 'stock', text: `${body.delta > 0 ? '+' : ''}${body.delta} → ${res.data}`, actor_id: ctx.user.id, resolved_at: new Date().toISOString() })).error);
    } else if (body.action === 'audit') {
      fail((await supabase.from('inv_items').update({ last_audit_at: new Date().toISOString() }).eq('id', body.id)).error);
    } else if (body.action === 'log') {
      fail((await supabase.from('inv_log').insert({ item_id: body.item_id, kind: body.kind, text: body.text, cost_czk: body.cost_czk, actor_id: ctx.user.id })).error);
      // Závada přesune položku do servisu (INV-010); zpět ji vrací úprava stavu položky.
      if (body.kind === 'fault' && body.item_id) fail((await supabase.from('inv_items').update({ status: 'service' }).eq('id', body.item_id).eq('status', 'available')).error);
    } else if (body.action === 'resolve') {
      fail((await supabase.from('inv_log').update({ resolved_at: new Date().toISOString() }).eq('id', body.id)).error);
    } else if (body.action === 'wish') {
      const row = { name: body.name, note: body.note, price_czk: body.price_czk, done: body.done };
      fail((body.id ? await supabase.from('inv_wishlist').update(row).eq('id', body.id) : await supabase.from('inv_wishlist').insert(row)).error);
    } else if (body.action === 'wish_delete') {
      fail((await supabase.from('inv_wishlist').delete().eq('id', body.id)).error);
    } else if (body.action === 'config') {
      if (body.config.iban && !isValidIban(body.config.iban)) return jsonError('invalid_iban', 400);
      fail((await supabase.from('site_settings').upsert({ key: INV_CONFIG_KEY, value: body.config, is_public: false }, { onConflict: 'key' })).error);
    } else {
      if (Date.parse(body.to) <= Date.parse(body.from)) return jsonError('invalid_input', 400);
      const res = await supabase.rpc('inv_create_loan', {
        p_user: null,
        p_name: body.borrower_name,
        p_email: body.borrower_email || null,
        p_from: body.from,
        p_to: body.to,
        p_items: body.items,
        p_status: 'approved',
        p_event: body.event_id,
        p_note: body.note,
        p_fee: 0,
        p_deposit: 0,
        p_max_active: 0,
        p_self_service: false,
      });
      if (res.error) {
        const code = loanErrorCode(res.error.message);
        if (code) return jsonError(code, 409);
        throw res.error;
      }
      target = res.data as string;
    }
    await logAdminAction(ctx, { action: `inventory.${body.action}`, targetType: 'inventory', targetId: target ?? 'inventory' });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/inventory');
  }
}
