import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { activeIntegrations, apiKeyAllows } from '@/lib/integrations-server';
import { rateLimit } from '@/lib/rate-limit';

/** Společné chování veřejného REST API: vypnuté = 404, anonym 60/min, s klíčem 600/min. */
export async function publicApi(req: Request, load: () => Promise<unknown>) {
  try {
    if (!(await activeIntegrations()).public_api) return jsonError('not_found', 404);
    const keyed = await apiKeyAllows(req, 'public:read');
    if (req.headers.get('authorization') && !keyed) return jsonError('unauthorized', 401);
    if (!rateLimit(`v1:${keyed ? 'key:' : ''}${getClientIp(req.headers) ?? 'unknown'}`, keyed ? 600 : 60, 60_000).ok) return jsonError('rate_limited', 429);
    return NextResponse.json({ data: await load() }, { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=60' } });
  } catch (error) {
    console.error('[api/v1]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
