import { authErrorResponse, requireModulePermission } from '@/lib/auth';
import { loadSummary } from '@/lib/analytics-server';
import { fmt } from '@/lib/format';
import { getDictionary } from '@/lib/get-dictionary';
import { renderPdf } from '@/lib/office-pdf';
import { pdfResponse } from '@/lib/office-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Anonymizovaný manažerský report s grafy (DEV-001, DEV-046). */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'analytics', 'view');
    const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get('days')) || 365, 7), 365);
    const s = await loadSummary(days);
    const t = (await getDictionary('cs')).analyticsPage.pdf;
    const body = [
      fmt(t.intro, { days }),
      fmt(t.events, { n: s.events, members: s.members }),
      fmt(t.views, { n: s.views }),
      fmt(t.funnel, { views: s.funnel.eventViews, clicks: s.funnel.clicks, registrations: s.funnel.registrations, attended: s.funnel.attended }),
      fmt(t.retention, { one: s.retention[0], two: s.retention[1], three: s.retention[2] }),
    ].join('\n\n');
    const pdf = await renderPdf({
      title: t.title,
      body,
      chart: [
        { title: t.pages, rows: s.pages.slice(0, 10) },
        { title: t.sources, rows: s.sources.slice(0, 10) },
        { title: t.years, rows: s.studyYears.map((g) => [g.label === '*' ? t.other : g.label, g.count] as [string, number]) },
        { title: t.programs, rows: s.programs.map((g) => [g.label === '*' ? t.other : g.label, g.count] as [string, number]) },
      ].filter((c) => c.rows.length),
    });
    return pdfResponse(pdf, `analytika-${days}-dni.pdf`);
  } catch (error) {
    return authErrorResponse(error, 'admin/analytics/pdf');
  }
}
