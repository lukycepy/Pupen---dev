import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { AVATAR_BUCKET, avatarPath, signAvatars } from '@/lib/avatars-server';
import { ModuleHidden, assertMemberModule } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Vlastní profilová fotka (MEM-010). Obrázek se překóduje na čtverec 256 px WebP (tím zmizí EXIF), leží
 * v privátním bucketu a ostatní členové ji uvidí jen se zapnutou viditelností v adresáři.
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'members');
    if (!rateLimit(`members-avatar:${ctx.user.id}`, 10, 60_000).ok) return jsonError('rate_limited', 429);
    if (Number(req.headers.get('content-length') || 0) > MAX_BYTES + 10_000) return jsonError('file_too_large', 413);
    const file = (await req.formData().catch(() => null))?.get('file');
    if (!(file instanceof File)) return jsonError('invalid_input', 400);
    if (file.size > MAX_BYTES) return jsonError('file_too_large', 413);
    let image: Buffer;
    try {
      const source = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40_000_000 });
      const meta = await source.metadata();
      if (!['jpeg', 'png', 'webp'].includes(meta.format ?? '')) return jsonError('invalid_input', 415);
      image = await source.rotate().resize(256, 256, { fit: 'cover' }).webp({ quality: 82 }).toBuffer();
    } catch {
      return jsonError('invalid_input', 415);
    }
    const supabase = getServerSupabase();
    const path = avatarPath(ctx.user.id);
    const { error: uploadError } = await supabase.storage.from(AVATAR_BUCKET).upload(path, image, { contentType: 'image/webp', upsert: true });
    if (uploadError) throw uploadError;
    const { error } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', ctx.user.id);
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'members/avatar');
  }
}

/** Vlastní fotka jako krátkodobý podepsaný odkaz (hlavička, menu). Bez fotky `url: null`, tedy iniciály. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const { data, error } = await getServerSupabase().from('profiles').select('avatar_path').eq('id', ctx.user.id).maybeSingle();
    if (error) throw error;
    const path = (data?.avatar_path as string | null) ?? null;
    const url = path ? ((await signAvatars([path])).get(path) ?? null) : null;
    return NextResponse.json({ url }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/avatar');
  }
}

export async function DELETE(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'members');
    const supabase = getServerSupabase();
    const { error } = await supabase.from('profiles').update({ avatar_path: null }).eq('id', ctx.user.id);
    if (error) throw error;
    const { error: removeError } = await supabase.storage.from(AVATAR_BUCKET).remove([avatarPath(ctx.user.id)]);
    if (removeError) throw removeError;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'members/avatar');
  }
}
