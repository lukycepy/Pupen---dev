import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uniqueSlug, uuidSchema } from '@/lib/admin-content-server';
import { articleQuality, canApprove, type Article, type ArticleStatus } from '@/lib/content';
import { getServerSupabase } from '@/lib/supabase-server';
import { ARTICLE_ADMIN_COLUMNS, articleFieldsSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const ACTIONS = ['save', 'submit', 'publish', 'reject', 'unpublish', 'archive', 'trash', 'restore'] as const;
const Body = z
  .object({
    action: z.enum(ACTIONS).default('save'),
    fields: articleFieldsSchema.optional(),
    /** Publikovat i přes upozornění kontroly kvality (ADM-051). */
    force: z.boolean().optional(),
  })
  .strict();

async function load(id: string): Promise<Article | null> {
  const { data, error } = await getServerSupabase().from('articles').select(ARTICLE_ADMIN_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as Article | null) ?? null;
}

export async function GET(req: Request, { params }: Params) {
  try {
    await requireModulePermission(req, 'news', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const item = await load(id);
    if (!item) return jsonError('not_found', 404);
    return NextResponse.json({ item }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/news/[id]');
  }
}

/**
 * Úprava a workflow článku: save (pole), submit (koncept → ke schválení), publish / reject (jen schvalovatel),
 * unpublish, archive, trash / restore (koš, ADM-019). Publikace s datem v budoucnu = plánovaná publikace (WEB-006).
 */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'news', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { action, fields, force } = parsed.data;

    const current = await load(id);
    if (!current) return jsonError('not_found', 404);
    const approver = canApprove(ctx.profile.role);

    if (current.deleted_at && action !== 'restore') return jsonError('in_trash', 409);
    // Publikovaný nebo archivovaný článek mění jen schvalovatel, jinak by šlo obejít schválení.
    if (!approver && (current.status === 'published' || current.status === 'archived') && action !== 'trash') return jsonError('approval_required', 403);

    const update: Record<string, unknown> = {};
    if (fields) {
      Object.assign(update, fields);
      update.slug = fields.slug && fields.slug !== current.slug ? await uniqueSlug('articles', fields.slug, id) : current.slug;
    }
    const next = { ...current, ...update } as Article;

    let nextStatus: ArticleStatus = current.status;
    switch (action) {
      case 'save':
        break;
      case 'submit':
        if (current.status !== 'draft') return jsonError('invalid_status', 409);
        nextStatus = 'pending_review';
        break;
      case 'publish':
        if (!approver) return jsonError('approval_required', 403);
        if (articleQuality(next).length && !force) return jsonError('quality_issues', 422);
        nextStatus = 'published';
        update.approved_by = ctx.user.id;
        update.published_at = next.published_at ?? new Date().toISOString();
        break;
      case 'reject':
        if (!approver) return jsonError('approval_required', 403);
        if (current.status !== 'pending_review') return jsonError('invalid_status', 409);
        nextStatus = 'draft';
        break;
      case 'unpublish':
        nextStatus = 'draft';
        break;
      case 'archive':
        if (!approver) return jsonError('approval_required', 403);
        nextStatus = 'archived';
        break;
      case 'trash':
        update.deleted_at = new Date().toISOString();
        break;
      case 'restore':
        update.deleted_at = null;
        break;
    }
    if (nextStatus !== current.status) update.status = nextStatus;

    const { data, error } = await getServerSupabase().from('articles').update(update).eq('id', id).select(ARTICLE_ADMIN_COLUMNS).single();
    if (error) throw error;

    const { oldValue, newValue } = diffFields(current as unknown as Record<string, unknown>, update);
    await logAdminAction(ctx, {
      action: action === 'save' ? 'article.updated' : `article.${action === 'trash' ? 'trashed' : action === 'restore' ? 'restored' : 'status_changed'}`,
      targetType: 'article',
      targetId: id,
      oldValue,
      newValue,
      details: { workflow_action: action, forced: action === 'publish' ? !!force : undefined },
    });
    return NextResponse.json({ item: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/news/[id]');
  }
}

/** Trvalé smazání jen z koše. */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'news', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const current = await load(id);
    if (!current) return jsonError('not_found', 404);
    if (!current.deleted_at) return jsonError('not_in_trash', 409);
    const { error } = await getServerSupabase().from('articles').delete().eq('id', id);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'article.deleted', targetType: 'article', targetId: id, oldValue: { slug: current.slug, title_cs: current.title_cs } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/news/[id]');
  }
}
