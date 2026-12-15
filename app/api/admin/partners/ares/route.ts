import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireModulePermission } from '@/lib/auth';
import { isValidIco, normalizeIco } from '@/lib/partners';
import { fetchAres } from '@/lib/partners-server';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** INT-015: GET ?ico=12345678 → název, DIČ a sídlo z ARES (limit 20 dotazů / min na správce). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'partners', 'edit');
    const ico = normalizeIco(new URL(req.url).searchParams.get('ico') ?? '');
    if (!isValidIco(ico)) return jsonError('invalid_ico', 400);
    if (!rateLimit(`ares:${ctx.user.id}`, 20, 60_000).ok) return jsonError('rate_limited', 429);
    const result = await fetchAres(ico);
    if (result === 'not_found') return jsonError('not_found', 404);
    if (!result) return jsonError('ares_unavailable', 502);
    return NextResponse.json({ result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/partners/ares');
  }
}
