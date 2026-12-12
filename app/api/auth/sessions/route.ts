import { NextResponse } from 'next/server';
import { getBearerToken, requireUser } from '@/lib/server-auth';
import { getRlsSupabase } from '@/lib/supabase-rls';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { logSystemAudit } from '@/lib/audit/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Aktivní přihlášení (sessions) přihlášeného uživatele – čte se jako uživatel přes RPC (jen vlastní řádky). */
export async function GET(req: Request) {
  try {
    await requireUser(req);
    const sb = getRlsSupabase(getBearerToken(req)!);
    const res = await sb.rpc('my_auth_sessions');
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, sessions: res.data || [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}

/** DELETE ?id=<session> – odhlásí jedno jiné zařízení (aktuální session RPC odmítne). */
export async function DELETE(req: Request) {
  try {
    const user = await requireUser(req);
    const id = new URL(req.url).searchParams.get('id');
    if (!isUuid(id)) return badRequest('INVALID_ID');
    const sb = getRlsSupabase(getBearerToken(req)!);
    const res = await sb.rpc('revoke_my_session', { p_session_id: id });
    if (res.error) throw res.error;
    await logSystemAudit({ actorType: 'member', actorUserId: user.id, action: 'SESSION_REVOKE', entityType: 'auth_session', entityId: id, req });
    return NextResponse.json({ ok: true, revoked: res.data === true });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: 'others_signed_out' } – jen auditní záznam po klientském signOut({ scope: 'others' }). */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    await logSystemAudit({ actorType: 'member', actorUserId: user.id, action: 'SESSIONS_SIGN_OUT_OTHERS', entityType: 'auth_session', req });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
