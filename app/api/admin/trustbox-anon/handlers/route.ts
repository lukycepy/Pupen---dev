import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { ANON_MAX_HANDLERS } from '@/lib/trustbox/anon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Správa pověřených osob (trust_box_handler, max. 2). Přiděluje superadmin; sám tím přístup k podnětům nezíská. */
export async function GET(req: Request) {
  try {
    await requireSuperadmin(req);
    const sb = getServerSupabase();
    const h = await sb.from('trust_box_handlers').select('user_id, created_at, created_by');
    if (h.error) throw h.error;
    const ids = ((h.data || []) as Array<{ user_id: string }>).map((r) => r.user_id);
    const p = ids.length ? await sb.from('profiles').select('id, email, first_name, last_name').in('id', ids) : { data: [] };
    const byId = new Map(((p.data || []) as Array<{ id: string; email: string | null; first_name: string | null; last_name: string | null }>).map((r) => [r.id, r]));
    return NextResponse.json({
      ok: true,
      max: ANON_MAX_HANDLERS,
      handlers: ((h.data || []) as Array<{ user_id: string; created_at: string; created_by: string | null }>).map((r) => ({ ...r, email: byId.get(r.user_id)?.email || null, name: [byId.get(r.user_id)?.first_name, byId.get(r.user_id)?.last_name].filter(Boolean).join(' ') })),
    });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { userId, enabled } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireSuperadmin(req);
    const b = (await req.json().catch(() => ({}))) as { userId?: unknown; enabled?: unknown };
    if (!isUuid(b.userId)) return badRequest('INVALID_ID');
    const sb = getServerSupabase();
    if (b.enabled === true) {
      const prof = await sb.from('profiles').select('id, is_admin, can_manage_admins').eq('id', b.userId).maybeSingle<{ id: string; is_admin: boolean; can_manage_admins: boolean }>();
      if (!prof.data || !(prof.data.is_admin || prof.data.can_manage_admins)) return badRequest('HANDLER_MUST_BE_ADMIN');
      const ins = await sb.from('trust_box_handlers').upsert([{ user_id: b.userId, created_by: user.email || null }], { onConflict: 'user_id', ignoreDuplicates: true });
      if (ins.error) return badRequest(/TRUST_BOX_HANDLER_LIMIT/.test(ins.error.message) ? 'TRUST_BOX_HANDLER_LIMIT' : 'SAVE_FAILED');
    } else {
      const del = await sb.from('trust_box_handlers').delete().eq('user_id', b.userId);
      if (del.error) throw del.error;
    }
    await writeAdminAudit({ adminEmail: user.email, action: b.enabled === true ? 'TRUSTBOX_HANDLER_GRANT' : 'TRUSTBOX_HANDLER_REVOKE', targetId: String(b.userId), details: { entity_type: 'trust_box_handler' } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
