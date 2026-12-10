import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Row = { id: string; email: string | null; first_name: string | null; last_name: string | null };

/**
 * GET ?query= – vyhledání členů pro výběr oprávněných voličů (eligible_scope = custom).
 * GET ?ids=a,b – jména k již vybraným ID (pro zobrazení uloženého konceptu).
 */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'voting', 'edit');
    const { searchParams } = new URL(req.url);
    const supabase = getServerSupabase();

    const ids = String(searchParams.get('ids') || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[0-9a-f-]{36}$/i.test(s))
      .slice(0, 500);
    if (ids.length) {
      const res = await supabase.from('profiles').select('id, email, first_name, last_name').in('id', ids);
      if (res.error) throw res.error;
      return NextResponse.json({ ok: true, users: (res.data || []) as Row[] });
    }

    const q = String(searchParams.get('query') || '').replace(/[%,()]/g, '').trim().slice(0, 64);
    if (q.length < 2) return NextResponse.json({ ok: true, users: [] });
    const pattern = `%${q}%`;
    const res = await supabase
      .from('profiles')
      .select('id, email, first_name, last_name')
      .eq('is_member', true)
      .or(`email.ilike.${pattern},first_name.ilike.${pattern},last_name.ilike.${pattern}`)
      .order('last_name', { ascending: true })
      .limit(15);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, users: (res.data || []) as Row[] });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error';
    return NextResponse.json({ error: message }, { status: message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500 });
  }
}
