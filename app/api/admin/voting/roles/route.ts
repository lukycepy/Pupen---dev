import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – týmy (RBAC role) pro omezení oprávněných voličů na konkrétní tým. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'voting', 'view');
    const supabase = getServerSupabase();
    const [roles, members] = await Promise.all([
      supabase.from('app_roles').select('id, name').order('name'),
      supabase.from('app_user_roles').select('role_id'),
    ]);
    if (roles.error) throw roles.error;
    const count = new Map<string, number>();
    for (const r of (members.data || []) as Array<{ role_id: string }>) count.set(r.role_id, (count.get(r.role_id) || 0) + 1);
    return NextResponse.json({ ok: true, roles: (roles.data || []).map((r) => ({ id: r.id, name: r.name, members: count.get(r.id) || 0 })) });
  } catch (e) {
    const m = e instanceof Error ? e.message : 'Error';
    return NextResponse.json({ error: m }, { status: m === 'Unauthorized' ? 401 : m === 'Forbidden' ? 403 : 500 });
  }
}
