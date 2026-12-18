import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS } from '@/lib/auth';
import { acquireCronLock, cronAuthorized, recordCronRun } from '@/lib/cron';
import { runLifecycle } from '@/lib/member-lifecycle-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Denní cron (Bearer CRON_SECRET): neaktivní členy (365 dní) zařadí do 30denní lhůty před smazáním a upozorní je,
 * účty s propadlou lhůtou anonymizuje a smaže. `?dry_run=1` jen vypíše, koho by se běh týkal, nic nemění.
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const dryRun = new URL(req.url).searchParams.get('dry_run') === '1';
  try {
    const result = await runLifecycle(dryRun);
    if (!dryRun) await recordCronRun('member-lifecycle', true, { scheduled: result.scheduled, deleted: result.deleted });
    return NextResponse.json({ ok: true, ...result, candidates: result.candidates.length, due: result.due.length }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/member-lifecycle]', error instanceof Error ? error.message : error);
    if (!dryRun) await recordCronRun('member-lifecycle', false, { error: 'failed' });
    return NextResponse.json({ error: 'failed' }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
