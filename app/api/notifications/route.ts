import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { isUuid, routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const isMissingTable = (e: unknown) => /user_notifications|schema cache|does not exist/i.test(String((e as { message?: string })?.message || ''));

/** GET – posledních N notifikací přihlášeného uživatele + počet nepřečtených. ?count=1 vrátí jen počet. */
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const url = new URL(req.url);
    const onlyCount = url.searchParams.get('count') === '1';
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 30)));
    const sb = getServerSupabase();
    const unread = await sb.from('user_notifications').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('is_read', false);
    if (unread.error) {
      if (isMissingTable(unread.error)) return NextResponse.json({ ok: true, unread: 0, items: [] });
      throw unread.error;
    }
    if (onlyCount) return NextResponse.json({ ok: true, unread: unread.count || 0 });
    const list = await sb
      .from('user_notifications')
      .select('id, type, title, body, link_url, is_read, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (list.error) throw list.error;
    return NextResponse.json({ ok: true, unread: unread.count || 0, items: list.data || [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}

/** PATCH { id } – označí jednu notifikaci jako přečtenou; { all: true } – všechny. */
export async function PATCH(req: Request) {
  try {
    const user = await requireUser(req);
    const b = (await req.json().catch(() => ({}))) as { id?: unknown; all?: unknown; read?: unknown };
    const read = b.read !== false;
    const patch = { is_read: read, read_at: read ? new Date().toISOString() : null };
    const sb = getServerSupabase();
    let q = sb.from('user_notifications').update(patch).eq('user_id', user.id);
    if (b.all === true) q = q.eq('is_read', !read);
    else if (isUuid(b.id)) q = q.eq('id', b.id);
    else return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    const r = await q;
    if (r.error && !isMissingTable(r.error)) throw r.error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
