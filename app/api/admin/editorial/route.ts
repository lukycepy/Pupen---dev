import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { EDITORIAL_STATUSES, buildPlannerEntries, editorialItemInput, normalizeHashtags, socialPostInput, validateSocialPost, type EditorialStatus } from '@/lib/social/scheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const toIso = (v: string | null) => {
  if (!v) return null;
  const d = new Date(v);
  if (!Number.isFinite(d.getTime())) throw new Error('INVALID_INPUT');
  return d.toISOString();
};

/** GET – redakční položky, příspěvky na sítě a sjednocený plán (vč. newsletterů a novinek). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'editorial', 'view');
    const sb = getServerSupabase();
    const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
    const [items, posts, drafts, campaigns, news] = await Promise.all([
      sb.from('editorial_items').select('*').order('publish_at', { ascending: true, nullsFirst: false }).limit(1000),
      sb.from('social_posts').select('*').order('scheduled_at', { ascending: true, nullsFirst: false }).limit(1000),
      sb.from('newsletter_drafts').select('id, subject, status, updated_at').order('updated_at', { ascending: false }).limit(50),
      sb.from('newsletter').select('id, subject, sent_at').gte('sent_at', since).order('sent_at', { ascending: false }).limit(50),
      sb.from('posts').select('id, title, published_at').or(`published_at.gte.${since},published_at.is.null`).limit(200),
    ]);
    for (const r of [items, posts]) if (r.error) throw r.error;
    const entries = buildPlannerEntries({
      items: items.data || [],
      posts: posts.data || [],
      drafts: drafts.data || [],
      campaigns: campaigns.data || [],
      news: news.data || [],
    });
    return NextResponse.json({ ok: true, items: items.data || [], posts: posts.data || [], entries });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: item_save | item_delete | post_save | post_delete | status, ... } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'editorial', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sb = getServerSupabase();
    const id = isUuid(b.id) ? b.id : null;
    const now = new Date().toISOString();
    const audit = (action: string, targetId: string, details?: unknown) => writeAdminAudit({ adminEmail: user.email, action, targetId, details });

    switch (String(b.action || '')) {
      case 'item_save': {
        const parsed = editorialItemInput.safeParse(b.item);
        if (!parsed.success) return badRequest('INVALID_INPUT');
        const row = { ...parsed.data, publish_at: toIso(parsed.data.publish_at), updated_at: now };
        const res = id
          ? await sb.from('editorial_items').update(row).eq('id', id).select('*').single()
          : await sb.from('editorial_items').insert([{ ...row, created_by_email: user.email }]).select('*').single();
        if (res.error) throw res.error;
        await audit(id ? 'EDITORIAL_UPDATE' : 'EDITORIAL_CREATE', res.data.id, { title: row.title, status: row.status });
        return NextResponse.json({ ok: true, item: res.data });
      }
      case 'post_save': {
        const parsed = socialPostInput.safeParse(b.post);
        if (!parsed.success) return badRequest('INVALID_INPUT');
        const p = parsed.data;
        const hashtags = normalizeHashtags(p.hashtags);
        const scheduled_at = toIso(p.scheduled_at);
        const warnings = validateSocialPost({ platforms: p.platforms, body: p.body, hashtags, status: p.status, scheduled_at });
        if (warnings.includes('MISSING_SCHEDULE')) return badRequest('SOCIAL_MISSING_SCHEDULE');
        const row = {
          ...p,
          hashtags,
          scheduled_at,
          published_at: p.status === 'published' ? now : null,
          updated_at: now,
        };
        const res = id
          ? await sb.from('social_posts').update(row).eq('id', id).select('*').single()
          : await sb.from('social_posts').insert([{ ...row, created_by_email: user.email }]).select('*').single();
        if (res.error) throw res.error;
        await audit(id ? 'SOCIAL_POST_UPDATE' : 'SOCIAL_POST_CREATE', res.data.id, { platforms: p.platforms, status: p.status });
        return NextResponse.json({ ok: true, post: res.data, warnings });
      }
      case 'status': {
        const status = String(b.status || '') as EditorialStatus;
        const table = b.source === 'social' ? 'social_posts' : b.source === 'editorial' ? 'editorial_items' : null;
        if (!id || !table || !EDITORIAL_STATUSES.includes(status)) return badRequest('INVALID_INPUT');
        const patch: Record<string, unknown> = { status, updated_at: now };
        if (table === 'social_posts') patch.published_at = status === 'published' ? now : null;
        const res = await sb.from(table).update(patch).eq('id', id).select('id').maybeSingle();
        if (res.error) throw res.error;
        if (!res.data) throw new Error('NOT_FOUND');
        await audit('EDITORIAL_STATUS', id, { table, status });
        return NextResponse.json({ ok: true });
      }
      case 'item_delete':
      case 'post_delete': {
        if (!id) return badRequest('MISSING_ID');
        const table = b.action === 'item_delete' ? 'editorial_items' : 'social_posts';
        const res = await sb.from(table).delete().eq('id', id);
        if (res.error) throw res.error;
        await audit(b.action === 'item_delete' ? 'EDITORIAL_DELETE' : 'SOCIAL_POST_DELETE', id);
        return NextResponse.json({ ok: true });
      }
      default:
        return badRequest('UNKNOWN_ACTION');
    }
  } catch (e) {
    return routeError(e);
  }
}
