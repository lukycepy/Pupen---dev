import { NextResponse } from 'next/server';
import { requireMember, hasModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { isUuid, routeError } from '@/lib/http/route-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – seznam článků (bez obsahu) s vyhledáváním ?q=; GET ?id= – detail. Články pro výbor vidí jen správci. */
export async function GET(req: Request) {
  try {
    const { profile } = await requireMember(req);
    const seesBoard = hasModulePermission(profile as unknown as Record<string, unknown>, 'wiki', 'view');
    const supabase = getServerSupabase();
    const url = new URL(req.url);
    const id = url.searchParams.get('id');
    if (id) {
      if (!isUuid(id)) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
      const r = await supabase.from('wiki_pages').select('id, category, title, content, visibility, updated_at').eq('id', id).eq('is_published', true).maybeSingle();
      if (r.error) throw r.error;
      if (!r.data || (r.data.visibility === 'board' && !seesBoard)) throw new Error('NOT_FOUND');
      return NextResponse.json({ ok: true, article: r.data });
    }
    let query = supabase.from('wiki_pages').select('id, category, title, visibility, updated_at').eq('is_published', true).order('category').order('title').limit(500);
    if (!seesBoard) query = query.eq('visibility', 'members');
    const q = (url.searchParams.get('q') || '').trim().replace(/[%,()]/g, '').slice(0, 60);
    if (q) query = query.or(`title.ilike.%${q}%,content.ilike.%${q}%,category.ilike.%${q}%`);
    const r = await query;
    if (r.error) throw r.error;
    return NextResponse.json({ ok: true, articles: r.data || [] });
  } catch (e) {
    return routeError(e);
  }
}
