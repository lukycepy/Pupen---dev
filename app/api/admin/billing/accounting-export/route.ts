import { NextResponse } from 'next/server';
import { requireAdmin, hasModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, routeError } from '@/lib/http/route-error';
import { buildAccountingCsv, buildPohodaXml, invoiceToDoc, merchToDoc, summarizeDocs, type AccountingDoc } from '@/lib/billing/accounting-export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const dayIso = (v: string | null, end: boolean) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T${end ? '23:59:59.999' : '00:00:00'}+01:00`);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
};

/**
 * GET /api/admin/billing/accounting-export?from=YYYY-MM-DD&to=YYYY-MM-DD&format=csv|pohoda|json&source=all|invoices|merch
 * Doklady za období pro účetnictví. Oprávnění: superadmin nebo modul budget/payments.
 */
export async function GET(req: Request) {
  try {
    const { user, profile } = await requireAdmin(req);
    if (!hasModulePermission(profile, 'budget', 'view') && !hasModulePermission(profile, 'payments', 'view')) throw new Error('Forbidden');
    const url = new URL(req.url);
    const from = dayIso(url.searchParams.get('from'), false);
    const to = dayIso(url.searchParams.get('to'), true);
    if (!from || !to || from > to) return badRequest('INVALID_PERIOD');
    if (Date.parse(to) - Date.parse(from) > 400 * 86_400_000) return badRequest('PERIOD_TOO_LONG');
    const format = ['csv', 'pohoda', 'json'].includes(String(url.searchParams.get('format'))) ? String(url.searchParams.get('format')) : 'csv';
    const source = ['invoices', 'merch'].includes(String(url.searchParams.get('source'))) ? String(url.searchParams.get('source')) : 'all';
    const sb = getServerSupabase();

    const docs: AccountingDoc[] = [];
    if (source !== 'merch') {
      const r = await sb.from('invoices').select('*').gte('issued_at', from).lte('issued_at', to).neq('status', 'draft').order('issued_at').limit(10_000);
      if (r.error) throw r.error;
      docs.push(...(r.data || []).map(invoiceToDoc));
    }
    if (source !== 'invoices') {
      const r = await sb
        .from('merch_orders')
        .select('id, created_at, customer_name, total_czk, variable_symbol, status, paid_at, payment_method, voucher_czk, discount_czk')
        .gte('created_at', from)
        .lte('created_at', to)
        .order('created_at')
        .limit(10_000);
      if (r.error) throw r.error;
      docs.push(...(r.data || []).map(merchToDoc));
    }
    docs.sort((a, b) => a.issuedAt.localeCompare(b.issuedAt));

    await writeAdminAudit({ adminEmail: user.email, action: 'ACCOUNTING_EXPORT', targetId: `${from.slice(0, 10)}..${to.slice(0, 10)}`, details: { format, source, count: docs.length } });
    const name = `ucetnictvi-${url.searchParams.get('from')}_${url.searchParams.get('to')}`;
    if (format === 'json') return NextResponse.json({ ok: true, summary: summarizeDocs(docs), docs }, { headers: { 'Cache-Control': 'no-store' } });
    if (format === 'pohoda') {
      return new NextResponse(buildPohodaXml(docs, { note: `Pupen ${from.slice(0, 10)} – ${to.slice(0, 10)}` }), {
        headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}-pohoda.xml"`, 'Cache-Control': 'no-store' },
      });
    }
    return new NextResponse(buildAccountingCsv(docs), {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"`, 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    return routeError(e);
  }
}
