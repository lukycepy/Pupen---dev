import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { ASSETS_BUCKET, BLOCK_PAGE_IMAGE_FOLDER, IMAGE_MAX_BYTES, IMAGE_MIME_TYPES } from '@/lib/block-page';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FORMATS = { 'image/jpeg': { format: 'jpeg', ext: 'jpg' }, 'image/png': { format: 'png', ext: 'png' }, 'image/webp': { format: 'webp', ext: 'webp' } } as const;
const MULTIPART_OVERHEAD = 64 * 1024;
const MAX_DIMENSION = 1600;

/** Nahrání obrázku pro stránku blokace IP whitelistu. Vrací veřejnou URL; uloží ji až PATCH /api/admin/settings. */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'settings', 'edit');
    if (!rateLimit(`whitelist-image:${ctx.user.id}`, 10, 60_000).ok) return jsonError('rate_limited', 429);
    if (Number(req.headers.get('content-length') || 0) > IMAGE_MAX_BYTES + MULTIPART_OVERHEAD) return jsonError('file_too_large', 413);

    const form = await req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) return jsonError('invalid_input', 400);
    if (file.size > IMAGE_MAX_BYTES) return jsonError('file_too_large', 413);
    const mime = IMAGE_MIME_TYPES.find((type) => type === file.type);
    if (!mime) return jsonError('invalid_image', 400);
    const { format, ext } = FORMATS[mime];

    // SEC-019: deklarovaný typ musí sedět se skutečným obsahem. Překódováním se navíc zahodí EXIF (např. GPS).
    let output: Buffer;
    try {
      const image = sharp(Buffer.from(await file.arrayBuffer()));
      if ((await image.metadata()).format !== format) return jsonError('invalid_image', 400);
      output = await image
        .rotate()
        .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
        .toFormat(format)
        .toBuffer();
    } catch {
      return jsonError('invalid_image', 400);
    }
    if (output.length > IMAGE_MAX_BYTES) return jsonError('file_too_large', 413);

    const path = `${BLOCK_PAGE_IMAGE_FOLDER}/${randomUUID()}.${ext}`;
    const bucket = getServerSupabase().storage.from(ASSETS_BUCKET);
    const { error } = await bucket.upload(path, output, { contentType: mime, cacheControl: '3600', upsert: false });
    if (error) throw error;
    const url = bucket.getPublicUrl(path).data.publicUrl;

    await logAdminAction(ctx, {
      action: 'site_setting.image_uploaded',
      targetType: 'site_setting',
      targetId: 'sandbox_ip_block_page',
      newValue: { url, size: output.length, type: mime },
    });

    return NextResponse.json({ url }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/settings/whitelist-image');
  }
}
