import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { visibleShowcase } from '@/lib/showcase-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildZip } from '@/lib/zip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Celé album jako ZIP (WEB-015): nejvýš 100 fotek, 3× za 10 minut z jedné adresy. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    if (!/^[a-z0-9-]{2,80}$/.test(slug) || !(await visibleShowcase())) return jsonError('not_found', 404);
    if (!rateLimit(`zip:${getClientIp(req.headers) ?? 'unknown'}`, 3, 600_000).ok || !rateLimit('zip:total', 20, 600_000).ok) return jsonError('rate_limited', 429);
    const db = getServerSupabase();
    const { data } = await db.from('gallery_albums').select('photos:gallery_photos(path, created_at)').eq('slug', slug).eq('published', true).eq('gallery_photos.approved', true).maybeSingle();
    if (!data) return jsonError('not_found', 404);
    const photos = (data.photos as { path: string; created_at: string }[]).sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(0, 100);
    const files = [];
    for (const [i, p] of photos.entries()) {
      const file = await db.storage.from('gallery').download(p.path);
      if (!file.error) files.push({ name: `${slug}-${String(i + 1).padStart(3, '0')}.jpg`, data: Buffer.from(await file.data.arrayBuffer()) });
    }
    return new NextResponse(new Uint8Array(buildZip(files)), { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${slug}.zip"`, 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[gallery/zip]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
