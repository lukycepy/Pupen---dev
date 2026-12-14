import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
import { uploadImage, uploadPdf } from '@/lib/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Kam smí který modul nahrávat. Obrázky bez EXIF do public-assets, PDF dokumentů do public-documents. */
const TARGETS = {
  news: { kind: 'image', folder: 'content/news' },
  events: { kind: 'image', folder: 'content/events' },
  about: { kind: 'image', folder: 'content/about' },
  documents: { kind: 'pdf', folder: '' },
} as const;
type Target = keyof typeof TARGETS;

/** POST /api/admin/uploads?module=news|events|about|documents (multipart, pole `file`). Vrací veřejnou URL. */
export async function POST(req: Request) {
  try {
    const moduleKey = new URL(req.url).searchParams.get('module') as Target | null;
    if (!moduleKey || !(moduleKey in TARGETS)) return jsonError('invalid_input', 400);
    const ctx = await requireModulePermission(req, moduleKey, 'edit');
    if (!rateLimit(`content-upload:${ctx.user.id}`, 20, 60_000).ok) return jsonError('rate_limited', 429);

    const target = TARGETS[moduleKey];
    const result = target.kind === 'pdf' ? await uploadPdf(req) : await uploadImage(req, target.folder);
    if (!result.ok) return jsonError(result.code, result.status);

    await logAdminAction(ctx, { action: 'content.file_uploaded', targetType: moduleKey, newValue: { url: result.url, size: result.size, type: result.type } });
    return NextResponse.json({ url: result.url }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/uploads');
  }
}
