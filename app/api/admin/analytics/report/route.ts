import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { routeError } from '@/lib/http/route-error';
import { annualReportCsv, computeAnnualReport, resolveReportRange } from '@/lib/reports/annual-report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?period=semester|academic|calendar|custom&from=&to=[&format=csv] – agregované metriky spolku. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'reports', 'view');
    const url = new URL(req.url);
    const range = resolveReportRange(url.searchParams.get('period'), url.searchParams.get('from'), url.searchParams.get('to'));
    const data = await computeAnnualReport(range);
    if (url.searchParams.get('format') === 'csv') {
      return new Response(annualReportCsv(data), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="pupen-prehled-${range.from}_${range.to}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    return NextResponse.json({ ok: true, report: data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return routeError(e);
  }
}
