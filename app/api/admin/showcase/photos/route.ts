import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { processPhoto } from '@/lib/showcase-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'showcase', 'edit');
    const form = await req.formData().catch(() => null);
    const album = String(form?.get('album') ?? '');
    const file = form?.get('file');
    if (!uuidSchema.safeParse(album).success || !(file instanceof File) || file.size > 15 * 1024 * 1024) return jsonError('invalid', 400);
    const db = getServerSupabase();
    const { data } = await db.from('gallery_albums').select('id').eq('id', album).maybeSingle();
    if (!data) return jsonError('not_found', 404);
    const image = await processPhoto(Buffer.from(await file.arrayBuffer())).catch(() => null);
    if (!image) return jsonError('invalid', 400);
    const name = `${album}/${randomUUID()}`;
    const storage = db.storage.from('gallery');
    for (const r of await Promise.all([storage.upload(`${name}.jpg`, image.full, { contentType: 'image/jpeg' }), storage.upload(`${name}.webp`, image.thumb, { contentType: 'image/webp' })])) if (r.error) throw r.error;
    const { error } = await db.from('gallery_photos').insert({ album_id: album, path: `${name}.jpg`, thumb: `${name}.webp` , blurry: image.blurry });
    if (error) throw error;
    await logAdminAction(ctx, { action: 'showcase.photo', targetType: 'showcase', details: { album } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/showcase/photos');
  }
}
