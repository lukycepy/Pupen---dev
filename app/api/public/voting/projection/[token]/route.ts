import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { loadProjectionSession } from '@/lib/voting-projection';
import { buildProjectionPayload } from '@/lib/voting-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'private, no-store, max-age=0', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' };

/**
 * Data 16:9 live projekce (VOT-012). Bez přihlášení: platí jen tajný token schůze, ověřený na serveru
 * service rolí (vědomá výjimka z pravidla 7 jako u vstupenek). Ven jdou jen názvy bodů, počet hlasujících,
 * kvórum a výsledky uzavřených bodů; žádná jména ani průběžné výsledky.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const ip = getClientIp(req.headers) ?? 'unknown';
  if (!rateLimit(`voting-projection:${ip}`, 120, 60_000).ok) return jsonError('rate_limited', 429);
  try {
    const { token } = await params;
    const session = await loadProjectionSession(token);
    if (!session) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: HEADERS });
    return NextResponse.json(await buildProjectionPayload(session), { headers: HEADERS });
  } catch (error) {
    console.error('[voting/projection]', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'server_error' }, { status: 500, headers: HEADERS });
  }
}
