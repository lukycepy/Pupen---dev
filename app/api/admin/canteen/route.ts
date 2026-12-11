import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { parseMenuText } from '@/lib/canteen/menu';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'canteen', 'view');
    const res = await getServerSupabase().from('canteen_menu_cache').select('*').order('menu_date', { ascending: false }).order('venue').limit(200);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, rows: res.data || [] });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action:'save', menu_date, venue, text } | { action:'delete', id } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'canteen', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const supabase = getServerSupabase();
    if (b.action === 'delete') {
      if (!isUuid(b.id)) return badRequest('INVALID_INPUT');
      const del = await supabase.from('canteen_menu_cache').delete().eq('id', b.id);
      if (del.error) throw del.error;
      await writeAdminAudit({ adminEmail: user.email, action: 'CANTEEN:delete', targetId: b.id });
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'save') {
      const venue = String(b.venue || '').trim().slice(0, 120);
      const menuDate = String(b.menu_date || '');
      if (!venue || !/^\d{4}-\d{2}-\d{2}$/.test(menuDate)) return badRequest('INVALID_INPUT');
      const res = await supabase
        .from('canteen_menu_cache')
        .upsert(
          { menu_date: menuDate, venue, items: parseMenuText(String(b.text || '')), source: 'manual', updated_at: new Date().toISOString(), updated_by_email: user.email || null },
          { onConflict: 'menu_date,venue' },
        )
        .select('id')
        .single();
      if (res.error) throw res.error;
      await writeAdminAudit({ adminEmail: user.email, action: 'CANTEEN:save', targetId: res.data.id });
      return NextResponse.json({ ok: true, id: res.data.id });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
