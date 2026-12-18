import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { automationModuleOn, loadAutomationConfig } from '@/lib/automation-config';
import { runAutomations } from '@/lib/automation-server';
import { acquireCronLock, cronAuthorized, recordCronRun } from '@/lib/cron';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Každých 5 minut: události z fronty a zapnuté periodické úlohy. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  try {
    let result: Record<string, unknown> = { skipped: true };
    if (await automationModuleOn()) result = await runAutomations(await loadAutomationConfig());
    else await getServerSupabase().from('automation_queue').delete().gt('id', 0);
    const ok = !result.failed;
    await recordCronRun('automation', ok, result);
    return NextResponse.json({ ok, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/automation]', error instanceof Error ? error.message : error);
    await recordCronRun('automation', false, {});
    return jsonError('server_error', 500);
  }
}
