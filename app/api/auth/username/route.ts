import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { badRequest, routeError } from '@/lib/http/route-error';
import { logSystemAudit } from '@/lib/audit/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const r = await getServerSupabase().from('profiles').select('username').eq('id', user.id).maybeSingle<{ username: string | null }>();
    return NextResponse.json({ ok: true, username: r.data?.username || '' });
  } catch (e) {
    return routeError(e);
  }
}

/** PUT { username } – přihlašovací jméno (a–z, 0–9, . _ -, 3–32 znaků); prázdné = odebrat. */
export async function PUT(req: Request) {
  try {
    const user = await requireUser(req);
    const b = (await req.json().catch(() => ({}))) as { username?: unknown };
    const v = String(b.username ?? '').trim().toLowerCase();
    if (v && !/^[a-z0-9._-]{3,32}$/.test(v)) return badRequest('USERNAME_INVALID');
    const sb = getServerSupabase();
    if (v) {
      const taken = await sb.from('profiles').select('id').eq('username', v).neq('id', user.id).maybeSingle();
      if (taken.data) return badRequest('USERNAME_TAKEN');
    }
    const up = await sb.from('profiles').update({ username: v || null }).eq('id', user.id);
    if (up.error) return badRequest(/uq_profiles_username/.test(up.error.message) ? 'USERNAME_TAKEN' : 'SAVE_FAILED');
    await logSystemAudit({ actorType: 'member', actorUserId: user.id, action: 'USERNAME_UPDATE', entityType: 'profiles', entityId: user.id, newValue: { username: v || null }, req });
    return NextResponse.json({ ok: true, username: v });
  } catch (e) {
    return routeError(e);
  }
}
