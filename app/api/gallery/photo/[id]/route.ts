import { NextResponse } from 'next/server';
import { jsonError, getSessionUser } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { hasModulePermission } from '@/lib/rbac';
import { visibleShowcase } from '@/lib/showcase-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Fotka se vydá jen ze zveřejněného alba viditelného modulu; správce vidí i koncepty. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const db = getServerSupabase();
    const { data } = await db.from('gallery_photos').select('path, thumb, approved, album:gallery_albums(published)').eq('id', id).maybeSingle();
    if (!data) return jsonError('not_found', 404);
    const published = data.approved && (data.album as unknown as { published: boolean } | null)?.published && (await visibleShowcase());
    if (!published) {
      const session = await getSessionUser();
      if (!session || !hasModulePermission(session.profile, 'showcase', 'view')) return jsonError('not_found', 404);
    }
    const thumb = new URL(req.url).searchParams.get('size') === 'thumb';
    const file = await db.storage.from('gallery').download((thumb ? data.thumb : data.path) as string);
    if (file.error) return jsonError('not_found', 404);
    return new NextResponse(file.data, { headers: { 'Content-Type': thumb ? 'image/webp' : 'image/jpeg', 'Cache-Control': published ? 'public, max-age=3600' : 'private, no-store', ...(thumb ? {} : { 'Content-Disposition': `attachment; filename="pupen-${id.slice(0, 8)}.jpg"` }) } });
  } catch (error) {
    console.error('[gallery/photo]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
