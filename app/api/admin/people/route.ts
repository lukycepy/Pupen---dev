import { NextResponse } from 'next/server';
import { hasModulePermission, requireAdmin } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/people?query= – vyhledání členů pro přiřazení do projektu / na směnu / do týmu akce. */
export async function GET(req: Request) {
  try {
    const { profile } = await requireAdmin(req);
    if (!hasModulePermission(profile, 'projects', 'edit') && !hasModulePermission(profile, 'shifts', 'edit')) throw new Error('Forbidden');
    const q = String(new URL(req.url).searchParams.get('query') || '').replace(/[%,()]/g, '').trim().slice(0, 64);
    if (q.length < 2) return NextResponse.json({ ok: true, users: [] });
    const pattern = `%${q}%`;
    const res = await getServerSupabase()
      .from('profiles')
      .select('id, email, first_name, last_name')
      .or(`email.ilike.${pattern},first_name.ilike.${pattern},last_name.ilike.${pattern}`)
      .order('last_name', { ascending: true })
      .limit(15);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, users: res.data || [] });
  } catch (e) {
    return routeError(e);
  }
}
