import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { ASSETS_BUCKET } from '@/lib/block-page';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';
import { WALLET_HERO } from '@/lib/wallet-config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BYTES = 5 * 1024 * 1024;

/** Nahrání banneru karty (PNG/JPG, min. 600 px na šířku); uloží se jako PNG 1032×336 do veřejného bucketu. URL vrací, uloží ji až `save`. */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'integrations', 'edit');
    if (!rateLimit(`wallet-hero:${ctx.user.id}`, 10, 60_000).ok) return jsonError('rate_limited', 429);
    if (Number(req.headers.get('content-length') || 0) > MAX_BYTES + 65_536) return jsonError('file_too_large', 413);
    const file = (await req.formData().catch(() => null))?.get('file');
    if (!(file instanceof File) || file.size > MAX_BYTES) return jsonError('invalid_input', 400);
    if (!['image/png', 'image/jpeg'].includes(file.type)) return jsonError('invalid_image', 400);
    let out: Buffer;
    try {
      const img = sharp(Buffer.from(await file.arrayBuffer()));
      const meta = await img.metadata();
      if (!['png', 'jpeg'].includes(meta.format ?? '') || (meta.width ?? 0) < 600) return jsonError('invalid_image', 400);
      out = await img.rotate().resize(WALLET_HERO.width, WALLET_HERO.height, { fit: 'cover' }).png().toBuffer();
    } catch {
      return jsonError('invalid_image', 400);
    }
    const path = `wallet/${randomUUID()}.png`;
    const bucket = getServerSupabase().storage.from(ASSETS_BUCKET);
    const { error } = await bucket.upload(path, out, { contentType: 'image/png', cacheControl: '3600', upsert: false });
    if (error) throw error;
    const url = bucket.getPublicUrl(path).data.publicUrl;
    await logAdminAction(ctx, { action: 'wallet.hero_uploaded', targetType: 'site_setting', targetId: 'wallet.config', newValue: { url, size: out.length } });
    return NextResponse.json({ url }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/wallet/hero');
  }
}
