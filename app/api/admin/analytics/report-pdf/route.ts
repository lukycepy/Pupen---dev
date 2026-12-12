import { requireModulePermission } from '@/lib/server-auth';
import { routeError } from '@/lib/http/route-error';
import { writeAdminAudit } from '@/lib/admin-audit';
import { annualReportPdf, computeAnnualReport, resolveReportRange } from '@/lib/reports/annual-report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?period=…&from=&to= – Výroční zpráva / Přehled období v brandovém PDF. */
export async function GET(req: Request) {
  try {
    const { user } = await requireModulePermission(req, 'reports', 'view');
    const url = new URL(req.url);
    const range = resolveReportRange(url.searchParams.get('period'), url.searchParams.get('from'), url.searchParams.get('to'));
    const pdf = await annualReportPdf(await computeAnnualReport(range));
    await writeAdminAudit({ adminEmail: user.email, action: 'REPORT:PDF', targetId: `${range.from}_${range.to}` }).catch(() => {});
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="pupen-vyrocni-zprava-${range.from}_${range.to}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return routeError(e);
  }
}
