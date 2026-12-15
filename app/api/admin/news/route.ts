import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uniqueSlug } from '@/lib/admin-content-server';
import { canApprove } from '@/lib/content';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { ARTICLE_ADMIN_COLUMNS, articleFieldsSchema } from './schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Seznam článků pro admin (?trash=1 = koš, ADM-019). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'news', 'view');
    const trash = new URL(req.url).searchParams.get('trash') === '1';
    let query = getServerSupabase().from('articles').select(ARTICLE_ADMIN_COLUMNS).order('updated_at', { ascending: false }).limit(500);
    query = trash ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null);
    const { data, error } = await query;
    if (error) throw error;
    // WEB-040: počty hodnocení užitečnosti (ano / ne) k článkům.
    const feedback: Record<string, { yes: number; no: number }> = {};
    const ids = (data ?? []).map((a) => a.id as string);
    for (let i = 0; i < ids.length; i += 300) {
      const { data: rows, error: fError } = await getServerSupabase().from('article_feedback').select('article_id, helpful').in('article_id', ids.slice(i, i + 300)).limit(50000);
      if (fError) throw fError;
      for (const r of rows ?? []) {
        const entry = (feedback[r.article_id as string] ??= { yes: 0, no: 0 });
        if (r.helpful) entry.yes += 1;
        else entry.no += 1;
      }
    }
    return NextResponse.json(
      { items: data ?? [], feedback, canEdit: effectiveAccess(ctx.profile, 'news') === 'edit', canApprove: canApprove(ctx.profile.role) },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/news');
  }
}

/** Nový článek vzniká vždy jako koncept. */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'news', 'edit');
    const parsed = articleFieldsSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const fields = parsed.data;
    const slug = await uniqueSlug('articles', fields.slug || fields.title_cs);
    const { data, error } = await getServerSupabase()
      .from('articles')
      .insert({ ...fields, slug, status: 'draft', author_id: ctx.user.id })
      .select(ARTICLE_ADMIN_COLUMNS)
      .single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'article.created', targetType: 'article', targetId: data.id, newValue: { slug, title_cs: fields.title_cs } });
    return NextResponse.json({ item: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/news');
  }
}
