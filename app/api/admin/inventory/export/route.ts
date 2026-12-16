import { authErrorResponse, logAdminAction, requireModulePermission } from '@/lib/auth';
import { csvCell } from '@/lib/inventory';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COLUMNS = ['name', 'category', 'owner', 'quantity', 'status', 'room', 'location', 'serial_number', 'warranty_until', 'next_inspection', 'invoice_url', 'last_audit_at'] as const;

/** Inventurní seznam pro účetnictví a FAPPZ (INV-021): CSV se středníky, otevře ho Excel. PDF přes tisk. */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'inventory', 'view');
    const { data, error } = await getServerSupabase().from('inv_items').select(COLUMNS.join(', ')).order('owner').order('name').limit(5000);
    if (error) throw error;
    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    const csv = '﻿' + [COLUMNS.join(';'), ...rows.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(';'))].join('\r\n');
    await logAdminAction(ctx, { action: 'inventory.export', targetType: 'inventory', targetId: 'items', details: { count: rows.length } });
    return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="inventura.csv"', 'Cache-Control': 'no-store' } });
  } catch (error) {
    return authErrorResponse(error, 'admin/inventory/export');
  }
}
