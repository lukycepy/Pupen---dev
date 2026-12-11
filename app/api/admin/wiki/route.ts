import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { richTextToSafeHtml } from '@/lib/richtext-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'wiki', 'view');
    const res = await getServerSupabase().from('wiki_pages').select('*').order('category').order('title').limit(1000);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, articles: res.data || [] });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action:'save', id?, category, title, content, visibility, is_published } | { action:'delete', id } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'wiki', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const supabase = getServerSupabase();
    if (b.action === 'delete') {
      if (!isUuid(b.id)) return badRequest('INVALID_INPUT');
      const del = await supabase.from('wiki_pages').delete().eq('id', b.id);
      if (del.error) throw del.error;
      await writeAdminAudit({ adminEmail: user.email, action: 'WIKI:delete', targetId: b.id });
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'save') {
      const title = String(b.title || '').trim().slice(0, 200);
      if (!title) return badRequest('INVALID_INPUT');
      const row = {
        title,
        category: String(b.category || 'Obecné').trim().slice(0, 60) || 'Obecné',
        content: richTextToSafeHtml(String(b.content || '')).slice(0, 100_000),
        visibility: b.visibility === 'board' ? 'board' : 'members',
        is_published: b.is_published !== false,
        updated_by_email: user.email || null,
        updated_at: new Date().toISOString(),
      };
      const res = isUuid(b.id)
        ? await supabase.from('wiki_pages').update(row).eq('id', b.id).select('id').single()
        : await supabase.from('wiki_pages').insert([row]).select('id').single();
      if (res.error) throw res.error;
      await writeAdminAudit({ adminEmail: user.email, action: 'WIKI:save', targetId: res.data.id });
      return NextResponse.json({ ok: true, id: res.data.id });
    }
    return badRequest('INVALID_ACTION');
  } catch (e) {
    return routeError(e);
  }
}
