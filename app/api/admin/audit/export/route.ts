import { NextResponse } from 'next/server';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { writeAdminAudit } from '@/lib/admin-audit';
import { routeError } from '@/lib/http/route-error';
import { buildCsv, safeCsvFilename } from '@/lib/csv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_ROWS = 20_000;
const PAGE = 1000;
const escLike = (q: string) => `%${q.replaceAll('%', '\\%').replaceAll('_', '\\_').replaceAll(',', ' ')}%`;
const isoOrNull = (v: string | null, endOfDay = false) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}/.test(v)) return null;
  const d = new Date(v.length === 10 ? `${v}T${endOfDay ? '23:59:59.999' : '00:00:00'}` : v);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
};

/**
 * GET /api/admin/audit/export?source=admin|audit&format=csv|json&q=&action=&from=YYYY-MM-DD&to=YYYY-MM-DD
 * Export filtrovaných záznamů auditního logu (oprávnění „logs“, max. 20 000 řádků). Export se sám zapíše do auditu.
 */
export async function GET(req: Request) {
  try {
    const { user } = await requireModulePermission(req, 'logs', 'view');
    const url = new URL(req.url);
    const source = url.searchParams.get('source') === 'audit' ? 'audit' : 'admin';
    const format = url.searchParams.get('format') === 'json' ? 'json' : 'csv';
    const q = String(url.searchParams.get('q') || '').trim().slice(0, 200);
    const action = String(url.searchParams.get('action') || '').trim().slice(0, 200);
    const from = isoOrNull(url.searchParams.get('from'));
    const to = isoOrNull(url.searchParams.get('to'), true);
    const sb = getServerSupabase();

    const rows: Record<string, unknown>[] = [];
    for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
      let query =
        source === 'admin'
          ? sb.from('admin_logs').select('id, created_at, admin_email, admin_name, action, target_id, details')
          : sb.from('audit_logs').select('id, created_at, actor_email, action, entity_type, entity_id, details, ip');
      if (from) query = query.gte('created_at', from);
      if (to) query = query.lte('created_at', to);
      if (action) query = query.ilike('action', escLike(action));
      if (q) {
        const v = escLike(q);
        query = source === 'admin' ? query.or(`admin_email.ilike.${v},admin_name.ilike.${v},action.ilike.${v},target_id.ilike.${v}`) : query.or(`actor_email.ilike.${v},action.ilike.${v},entity_type.ilike.${v}`);
      }
      const res = await query.order('created_at', { ascending: false }).range(offset, offset + PAGE - 1);
      if (res.error) throw res.error;
      rows.push(...((res.data || []) as Record<string, unknown>[]));
      if ((res.data || []).length < PAGE) break;
    }

    await writeAdminAudit({ adminEmail: user.email, action: 'AUDIT_LOG_EXPORT', targetId: source, details: { format, q, action, from, to, rows: rows.length } });
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = format === 'csv' ? safeCsvFilename(`audit-${source}-${stamp}.csv`) : `audit-${source}-${stamp}.json`;
    const headers = { 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'no-store' };

    if (format === 'json') {
      return new NextResponse(JSON.stringify({ exported_at: new Date().toISOString(), source, filters: { q, action, from, to }, count: rows.length, truncated: rows.length >= MAX_ROWS, items: rows }, null, 2), {
        headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    const cols = source === 'admin' ? ['created_at', 'admin_email', 'admin_name', 'action', 'target_id', 'details'] : ['created_at', 'actor_email', 'action', 'entity_type', 'entity_id', 'ip', 'details'];
    const csv = buildCsv([cols, ...rows.map((r) => cols.map((c) => (c === 'details' ? JSON.stringify(r[c] ?? null) : (r[c] as string | null))))]);
    return new NextResponse(csv, { headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' } });
  } catch (e) {
    return routeError(e);
  }
}
