import { NextResponse } from 'next/server';
import { requireCronRequest } from '@/lib/cron-auth';
import { runTrustBoxSlaCheck } from '@/lib/trustbox/sla';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!(await requireCronRequest(req))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  try {
    return NextResponse.json({ ok: true, ...(await runTrustBoxSlaCheck()) });
  } catch (e: unknown) {
    console.error('[cron:trustbox-sla]', e instanceof Error ? e.message : 'Error');
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
