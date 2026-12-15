import { authErrorResponse, jsonError, NO_STORE_HEADERS } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { readImage, requireTrustboxHandler } from '@/lib/trustbox-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ messageId: string; index: string }> };

/** Dešifrovaný obrázek pro řešitele. */
export async function GET(req: Request, { params }: Params) {
  try {
    await requireTrustboxHandler(req, 'view');
    const { messageId, index } = await params;
    const i = Number(index);
    if (!uuidSchema.safeParse(messageId).success || !Number.isInteger(i) || i < 0 || i > 2) return jsonError('not_found', 404);
    const image = await readImage(messageId, null, i);
    if (!image) return jsonError('not_found', 404);
    return new Response(new Uint8Array(image), { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'image/jpeg', 'Content-Disposition': 'inline' } });
  } catch (error) {
    return authErrorResponse(error, 'admin/trustbox/attachments');
  }
}
