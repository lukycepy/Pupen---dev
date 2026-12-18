import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { rateLimit } from '@/lib/rate-limit';
import { safeFetch } from '@/lib/safe-fetch';
import { uploadImage } from '@/lib/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ url: z.string().trim().url().max(500) }).strict();
const MIMES = ['image/png', 'image/jpeg', 'image/webp'];

function candidates(html: string, base: string): string[] {
  const out: string[] = [];
  for (const tag of html.match(/<(?:meta|link)\b[^>]*>/gi) ?? []) {
    const key = /(?:property|name|rel)=["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase() ?? '';
    const val = /(?:content|href)=["']([^"']+)["']/i.exec(tag)?.[1];
    if (!val || !/^(og:image|twitter:image|apple-touch-icon|icon|shortcut icon)$/.test(key)) continue;
    try {
      out.push(new URL(val, base).toString());
    } catch {
      /* neplatná adresa */
    }
  }
  return out;
}

/**
 * Logo partnera z adresy jeho webu (og:image, apple-touch-icon, favicon). Jen veřejné https adresy (safeFetch),
 * obrázek se přepracuje stejně jako ruční nahrání (WebP, bez EXIF). Oprávnění partners/edit, limit 10/h.
 */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'partners', 'edit');
    if (!rateLimit(`partners-logo:${ctx.user.id}`, 10, 3_600_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const page = await safeFetch(parsed.data.url, { maxBytes: 600_000 });
    if (!page) return jsonError('not_found', 404);
    const urls = [...candidates(page.body.toString('utf8'), page.finalUrl), new URL('/favicon.ico', page.finalUrl).toString()];
    for (const u of urls.slice(0, 5)) {
      const img = await safeFetch(u, { maxBytes: 3_000_000 });
      if (!img || !MIMES.includes(img.contentType)) continue;
      const form = new FormData();
      form.set('file', new File([new Uint8Array(img.body)], 'logo', { type: img.contentType }));
      const result = await uploadImage(new Request('http://local/upload', { method: 'POST', body: form }), 'content/partners');
      if (!result.ok) continue;
      await logAdminAction(ctx, { action: 'partner.logo_fetched', targetType: 'partner', details: { host: new URL(page.finalUrl).hostname } });
      return NextResponse.json({ url: result.url }, { headers: NO_STORE_HEADERS });
    }
    return jsonError('not_found', 404);
  } catch (error) {
    return authErrorResponse(error, 'admin/partners/logo-from-url');
  }
}
