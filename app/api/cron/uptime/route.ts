import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { recordUptimeCheck } from '@/lib/status/uptime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Cron (např. každých 5 min): zapíše jednu kontrolu dostupnosti do uptime_checks. */
export async function GET(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  try {
    const result = await recordUptimeCheck('cron');
    return NextResponse.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[cron:uptime]', e instanceof Error ? e.message : String((e as { message?: unknown })?.message || e));
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
