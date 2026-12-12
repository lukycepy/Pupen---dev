import { NextResponse } from 'next/server';
import { routeError } from '@/lib/http/route-error';
import { isTrustBoxHandler, listHandlerReports, requireTrustBoxHandler } from '@/lib/trustbox/anon';
import { isAnonTrustBoxConfigured } from '@/lib/trustbox/anon-crypto';
import { requireAdmin } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?me=1 → { handler, configured } pro libovolného admina; jinak seznam podnětů (jen pověřená osoba). */
export async function GET(req: Request) {
  try {
    if (new URL(req.url).searchParams.get('me') === '1') {
      const { user } = await requireAdmin(req);
      return NextResponse.json({ ok: true, handler: await isTrustBoxHandler(user.id), configured: isAnonTrustBoxConfigured() });
    }
    await requireTrustBoxHandler(req);
    if (!isAnonTrustBoxConfigured()) return NextResponse.json({ error: 'TRUSTBOX_NOT_CONFIGURED' }, { status: 503 });
    return NextResponse.json({ ok: true, reports: await listHandlerReports() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}
