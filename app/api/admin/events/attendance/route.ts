import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { routeError } from '@/lib/http/route-error';
import { resolveReportRange } from '@/lib/reports/annual-report';
import { computeAttendanceStats } from '@/lib/events/attendance-stats';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?period=semester|academic|calendar|custom&from=&to= – registrace vs. odbavení u vstupu. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'reports', 'view');
    const url = new URL(req.url);
    const range = resolveReportRange(url.searchParams.get('period'), url.searchParams.get('from'), url.searchParams.get('to'));
    const stats = await computeAttendanceStats(range);
    return NextResponse.json({ ok: true, stats }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}
