import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { activeIntegrations } from '@/lib/integrations-server';
import { getPublicBaseUrl } from '@/lib/public-base-url';

export const dynamic = 'force-dynamic';

const get = (summary: string, extra: Record<string, unknown> = {}) => ({ get: { summary, responses: { '200': { description: 'OK' }, '404': { description: 'API disabled' }, '429': { description: 'Rate limited' } }, ...extra } });

export async function GET() {
  if (!(await activeIntegrations()).public_api) return jsonError('not_found', 404);
  return NextResponse.json({
    openapi: '3.0.3',
    info: { title: 'Pupen public API', version: '1' },
    servers: [{ url: getPublicBaseUrl() }],
    components: { securitySchemes: { key: { type: 'http', scheme: 'bearer' } } },
    paths: {
      '/api/v1/events': get('Upcoming public events'),
      '/api/v1/articles': get('Published articles'),
      '/api/calendar': get('Public calendar entries'),
      '/api/v1/stats': get('Attendance per event (scope stats:read)', { security: [{ key: [] }] }),
    },
  });
}
