import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – GDPR žádosti s dopočtenými zbývajícími dny a posledních 200 záznamů souhlasů (?email= filtr). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'gdpr', 'view');
    const supabase = getServerSupabase();
    const email = (new URL(req.url).searchParams.get('email') || '').trim().toLowerCase().replace(/[%,()]/g, '');
    let cq = supabase.from('consent_log').select('id, email, user_id, consent_type, granted, version, source, created_at').order('created_at', { ascending: false }).limit(200);
    if (email) cq = cq.ilike('email', `%${email}%`);
    const [reqs, consents] = await Promise.all([
      supabase.from('gdpr_requests').select('*').order('status').order('due_at', { ascending: true }).limit(300),
      cq,
    ]);
    if (reqs.error) throw reqs.error;
    if (consents.error) throw consents.error;
    const now = Date.now();
    return NextResponse.json({
      ok: true,
      requests: (reqs.data || []).map((r) => ({ ...r, days_left: Math.ceil((Date.parse(r.due_at) - now) / 86_400_000) })),
      consents: consents.data || [],
    });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { id, status: 'done'|'rejected'|'open', note } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'gdpr', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const status = String(b.status);
    if (!isUuid(b.id) || !['open', 'done', 'rejected'].includes(status)) return badRequest('INVALID_INPUT');
    const upd = await getServerSupabase()
      .from('gdpr_requests')
      .update({ status, note: String(b.note || '').slice(0, 1000) || null, handled_at: status === 'open' ? null : new Date().toISOString(), handled_by_email: status === 'open' ? null : user.email || null })
      .eq('id', b.id);
    if (upd.error) throw upd.error;
    await writeAdminAudit({ adminEmail: user.email, action: 'GDPR:request_update', targetId: b.id, details: { status } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
