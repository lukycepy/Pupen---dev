import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { ENTRY_KINDS, SEASONS } from '@/lib/showcase';
import { SHOWCASE_KEY, loadShowcase } from '@/lib/showcase-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'showcase', 'view');
    const db = getServerSupabase();
    const [config, entries, albums, ideas] = await Promise.all([
      loadShowcase(),
      db.from('showcase_entries').select('*').order('kind').order('position'),
      db.from('gallery_albums').select('*, photos:gallery_photos(id, approved, blurry)').order('taken_on', { ascending: false }),
      db.from('ideas').select('*').order('created_at', { ascending: false }).limit(200),
    ]);
    for (const r of [entries, albums, ideas]) if (r.error) throw r.error;
    return NextResponse.json({ config, entries: entries.data, albums: albums.data, ideas: ideas.data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/showcase');
  }
}

const text = (max: number) => z.string().trim().max(max);
const entry = z.object({ kind: z.enum(ENTRY_KINDS), slug: z.string().regex(/^[a-z0-9-]{0,60}$/), title_cs: text(160).min(1), title_en: text(160), body_cs: text(20000), body_en: text(20000), meta: text(300), position: z.number().int().min(0).max(9999), published: z.boolean() });
const album = z.object({ slug: z.string().regex(/^[a-z0-9-]{2,80}$/), title_cs: text(160).min(1), title_en: text(160), taken_on: z.string().date(), published: z.boolean() });

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('config'), config: z.object({ season: z.enum(SEASONS), finance_public: z.boolean(), embed: z.boolean() }) }),
  z.object({ action: z.literal('entry'), id: uuidSchema.optional(), row: entry }),
  z.object({ action: z.literal('album'), id: uuidSchema.optional(), row: album }),
  z.object({ action: z.literal('delete'), table: z.enum(['showcase_entries', 'gallery_albums', 'gallery_photos', 'ideas']), id: uuidSchema }),
  z.object({ action: z.literal('approve'), id: uuidSchema }),
  z.object({ action: z.literal('idea'), id: uuidSchema, status: z.enum(['accepted', 'rejected']) }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'showcase', 'edit');
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    const db = getServerSupabase();
    const run = async (p: PromiseLike<{ error: unknown }>) => {
      const { error } = await p;
      if (error) throw error;
    };
    // Zveřejnění hospodaření a vkládání na cizí weby rozhoduje admin.
    if (b.action === 'config' && ctx.profile.role !== 'admin' && ctx.profile.role !== 'superadmin') return jsonError('forbidden', 403);

    if (b.action === 'config') await run(db.from('site_settings').upsert({ key: SHOWCASE_KEY, value: b.config, is_public: false }, { onConflict: 'key' }));
    else if (b.action === 'approve') await run(db.from('gallery_photos').update({ approved: true }).eq('id', b.id));
    else if (b.action === 'entry' || b.action === 'album') {
      const table = b.action === 'entry' ? 'showcase_entries' : 'gallery_albums';
      const res = await (b.id ? db.from(table).update(b.row).eq('id', b.id) : db.from(table).insert(b.row));
      if (res.error) return jsonError(res.error.code === '23505' ? 'conflict' : 'server_error', res.error.code === '23505' ? 409 : 500);
    } else if (b.action === 'delete') {
      // Soubory z úložiště se mažou spolu se záznamem.
      if (b.table === 'gallery_albums' || b.table === 'gallery_photos') {
        const { data } = await db.from('gallery_photos').select('path, thumb').eq(b.table === 'gallery_albums' ? 'album_id' : 'id', b.id);
        const paths = (data ?? []).flatMap((p) => [p.path as string, p.thumb as string]);
        if (paths.length) await db.storage.from('gallery').remove(paths);
      }
      await run(db.from(b.table).delete().eq('id', b.id));
    } else {
      // Přijatý nápad se rovnou propíše do úkolů (AUT-042).
      const { data } = await db.from('ideas').update({ status: b.status }).eq('id', b.id).eq('status', 'new').select('title, body').maybeSingle();
      if (!data) return jsonError('conflict', 409);
      if (b.status === 'accepted') {
        const task = await db.from('tasks').insert({ title: String(data.title).slice(0, 200), description: data.body, position: Date.now() }).select('id').single();
        if (task.error) throw task.error;
        await run(db.from('ideas').update({ task_id: task.data.id }).eq('id', b.id));
      }
    }
    await logAdminAction(ctx, { action: `showcase.${b.action}`, targetType: 'showcase', details: 'table' in b ? { table: b.table } : {} });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/showcase');
  }
}
