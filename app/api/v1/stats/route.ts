import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { attendanceRows } from '@/lib/integrations-stats';
import { activeIntegrations, apiKeyAllows } from '@/lib/integrations-server';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    if (!(await activeIntegrations()).public_api) return jsonError('not_found', 404);
    if (!rateLimit(`v1stats:${getClientIp(req.headers) ?? 'unknown'}`, 30, 60_000).ok) return jsonError('rate_limited', 429);
    if (!(await apiKeyAllows(req, 'stats:read'))) return jsonError('unauthorized', 401);
    return NextResponse.json({ data: await attendanceRows() }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[api/v1/stats]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
