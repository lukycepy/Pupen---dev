import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { invalidateChangelogCache } from '@/lib/changelog';
import { parseCategoryInput, parseEntryInput, parseItemInput } from '@/lib/roadmap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function refreshPublicPages() {
  invalidateChangelogCache();
  try {
    revalidatePath('/[lang]/roadmap', 'page');
    revalidatePath('/[lang]/changelog', 'page');
  } catch {
    // mimo request kontext Next (testy) – nevadí, stránky jsou dynamické
  }
}

/** GET /api/admin/roadmap – kategorie, položky (vč. dokončených) a dynamické záznamy changelogu. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'roadmap', 'view');
    const supabase = getServerSupabase();
    const [categories, items, entries] = await Promise.all([
      supabase.from('roadmap_categories').select('*').order('sort_order').order('created_at'),
      supabase.from('roadmap_items').select('*').order('sort_order').order('created_at'),
      supabase.from('changelog_entries').select('*').order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(500),
    ]);
    for (const r of [categories, items, entries]) if (r.error) throw r.error;
    return NextResponse.json({ ok: true, categories: categories.data, items: items.data, entries: entries.data });
  } catch (e) {
    return routeError(e);
  }
}

/**
 * POST /api/admin/roadmap { action, ... }
 *   category_create / category_update {id} / category_delete {id}
 *   item_create / item_update {id} / item_delete {id} / item_reorder {ids: [...]} (pořadí v rámci kategorie)
 *   item_complete {id, text_cs, text_en, type, area, access, href, version} – „Dokončit a přesunout do changelogu“
 *   entry_create / entry_update {id} / entry_delete {id}
 * Přepnutí položky na `done` přes item_update vytvoří záznam changelogu automaticky (DB trigger, text z názvu a popisu).
 */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'roadmap', 'edit');
    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    const action = String(body.action || '');
    const supabase = getServerSupabase();
    const actor = user.email || null;
    const now = new Date().toISOString();
    const audit = (a: string, targetId: string, details?: unknown) => writeAdminAudit({ adminEmail: actor, action: a, targetId, details });
    const done = (payload: Record<string, unknown> = {}) => {
      refreshPublicPages();
      return NextResponse.json({ ok: true, ...payload });
    };

    switch (action) {
      case 'category_create': {
        const parsed = parseCategoryInput({ ...body, slug: body.slug || body.title_cs }, 'create');
        if (!parsed.ok) return badRequest(parsed.error);
        const ins = await supabase.from('roadmap_categories').insert([parsed.row]).select('*').single();
        if (ins.error) {
          if ((ins.error as { code?: string }).code === '23505') return badRequest('SLUG_TAKEN');
          throw ins.error;
        }
        await audit('ROADMAP_CATEGORY_CREATE', ins.data.id, { title: ins.data.title_cs });
        return done({ category: ins.data });
      }
      case 'category_update': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const parsed = parseCategoryInput(body, 'update');
        if (!parsed.ok) return badRequest(parsed.error);
        const up = await supabase.from('roadmap_categories').update({ ...parsed.row, updated_at: now }).eq('id', body.id).select('*').maybeSingle();
        if (up.error) {
          if ((up.error as { code?: string }).code === '23505') return badRequest('SLUG_TAKEN');
          throw up.error;
        }
        if (!up.data) throw new Error('NOT_FOUND');
        await audit('ROADMAP_CATEGORY_UPDATE', up.data.id, parsed.row);
        return done({ category: up.data });
      }
      case 'category_delete': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const cnt = await supabase.from('roadmap_items').select('id', { count: 'exact', head: true }).eq('category_id', body.id);
        if (cnt.error) throw cnt.error;
        if (cnt.count) throw new Error('CATEGORY_NOT_EMPTY');
        const del = await supabase.from('roadmap_categories').delete().eq('id', body.id).select('id, title_cs');
        if (del.error) throw del.error;
        if (!del.data?.length) throw new Error('NOT_FOUND');
        await audit('ROADMAP_CATEGORY_DELETE', String(body.id), { title: del.data[0].title_cs });
        return done();
      }
      case 'item_create': {
        const parsed = parseItemInput(body, 'create');
        if (!parsed.ok) return badRequest(parsed.error);
        if (parsed.row.sort_order === undefined) {
          const last = await supabase.from('roadmap_items').select('sort_order').eq('category_id', parsed.row.category_id!).order('sort_order', { ascending: false }).limit(1).maybeSingle();
          parsed.row.sort_order = (last.data?.sort_order ?? 0) + 10;
        }
        const ins = await supabase.from('roadmap_items').insert([{ ...parsed.row, created_by_email: actor }]).select('*').single();
        if (ins.error) throw ins.error;
        await audit('ROADMAP_ITEM_CREATE', ins.data.id, { title: ins.data.title_cs, status: ins.data.status });
        return done({ item: ins.data });
      }
      case 'item_update': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const parsed = parseItemInput(body, 'update');
        if (!parsed.ok) return badRequest(parsed.error);
        const up = await supabase.from('roadmap_items').update(parsed.row).eq('id', body.id).select('*').maybeSingle();
        if (up.error) throw up.error;
        if (!up.data) throw new Error('NOT_FOUND');
        await audit('ROADMAP_ITEM_UPDATE', up.data.id, parsed.row);
        return done({ item: up.data });
      }
      case 'item_delete': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const del = await supabase.from('roadmap_items').delete().eq('id', body.id).select('id, title_cs');
        if (del.error) throw del.error;
        if (!del.data?.length) throw new Error('NOT_FOUND');
        await audit('ROADMAP_ITEM_DELETE', String(body.id), { title: del.data[0].title_cs });
        return done();
      }
      case 'item_reorder': {
        const ids = Array.isArray(body.ids) ? body.ids.filter(isUuid).slice(0, 500) : [];
        if (!ids.length) return badRequest('MISSING_ID');
        for (let i = 0; i < ids.length; i += 1) {
          const up = await supabase.from('roadmap_items').update({ sort_order: (i + 1) * 10 }).eq('id', ids[i]);
          if (up.error) throw up.error;
        }
        await audit('ROADMAP_ITEM_REORDER', ids[0], { count: ids.length });
        return done();
      }
      case 'item_complete': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const parsed = parseEntryInput(body);
        if (!parsed.ok) return badRequest(parsed.error);
        const r = parsed.row;
        const rpc = await supabase.rpc('roadmap_complete_item', {
          p_item_id: body.id,
          p_text_cs: r.text_cs,
          p_text_en: r.text_en || null,
          p_type: r.type,
          p_area: r.area,
          p_access: r.access,
          p_href: r.href,
          p_version: r.version,
          p_actor_email: actor,
        });
        if (rpc.error) throw rpc.error;
        await audit('ROADMAP_ITEM_COMPLETE', String(body.id), { changelogEntryId: rpc.data, text: r.text_cs });
        return done({ entryId: rpc.data });
      }
      case 'entry_create': {
        const parsed = parseEntryInput(body);
        if (!parsed.ok) return badRequest(parsed.error);
        const r = parsed.row;
        const ins = await supabase
          .from('changelog_entries')
          .insert([{ ...r, area: r.area || 'web', text_en: r.text_en || r.text_cs, created_by_email: actor, published_at: r.is_published === false ? null : now }])
          .select('*')
          .single();
        if (ins.error) throw ins.error;
        await audit('CHANGELOG_ENTRY_CREATE', ins.data.id, { text: r.text_cs });
        return done({ entry: ins.data });
      }
      case 'entry_update': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const parsed = parseEntryInput(body);
        if (!parsed.ok) return badRequest(parsed.error);
        const r = parsed.row;
        const patch: Record<string, unknown> = { ...r, area: r.area || 'web', text_en: r.text_en || r.text_cs, updated_at: now };
        if (r.is_published === true) patch.published_at = now;
        const up = await supabase.from('changelog_entries').update(patch).eq('id', body.id).select('*').maybeSingle();
        if (up.error) throw up.error;
        if (!up.data) throw new Error('NOT_FOUND');
        await audit('CHANGELOG_ENTRY_UPDATE', up.data.id, { text: r.text_cs, published: up.data.is_published });
        return done({ entry: up.data });
      }
      case 'entry_delete': {
        if (!isUuid(body.id)) return badRequest('MISSING_ID');
        const del = await supabase.from('changelog_entries').delete().eq('id', body.id).select('id, text_cs');
        if (del.error) throw del.error;
        if (!del.data?.length) throw new Error('NOT_FOUND');
        await audit('CHANGELOG_ENTRY_DELETE', String(body.id), { text: del.data[0].text_cs });
        return done();
      }
      default:
        return badRequest('UNKNOWN_ACTION');
    }
  } catch (e) {
    return routeError(e);
  }
}
