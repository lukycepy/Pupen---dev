import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { cronAuthorized, recordCronRun } from '@/lib/cron';
import { activeIntegrations, processDeliveries, publishSocial } from '@/lib/integrations-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Každých 5 minut: webhooky a schválené příspěvky na Facebook. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  try {
    const result = { ...(await processDeliveries()), social: (await activeIntegrations()).meta_publish ? await publishSocial() : 0 };
    await recordCronRun('integrations', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/integrations]', error instanceof Error ? error.message : error);
    await recordCronRun('integrations', false, {});
    return jsonError('server_error', 500);
  }
}
