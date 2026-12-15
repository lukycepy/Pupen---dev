import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { pendingInfoRequest, TRUSTBOX_STAFF_STATUSES } from '@/lib/trustbox';
import { loadMessages, purgeReports, requireTrustboxHandler } from '@/lib/trustbox-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const REPORT_COLUMNS = 'id, label, status, category, created_at, last_reporter_at, last_staff_at, resolved_at';

/** Detail podnětu s dešifrovaným vláknem. Čtení se zapisuje do auditu (kdo a kdy otevřel), bez obsahu. */
export async function GET(req: Request, { params }: Params) {
  try {
    const ctx = await requireTrustboxHandler(req, 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('trustbox_reports').select(REPORT_COLUMNS).eq('id', id).neq('status', 'unverified').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    const messages = await loadMessages(id);
    await logAdminAction(ctx, { action: 'trustbox.report_viewed', targetType: 'trustbox_report', targetId: id });
    return NextResponse.json({ report: data, messages, pendingRequest: pendingInfoRequest(messages) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/trustbox/reports/[id]');
  }
}

export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireTrustboxHandler(req, 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = z.object({ status: z.enum(TRUSTBOX_STAFF_STATUSES) }).strict().safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase.from('trustbox_reports').select('status').eq('id', id).neq('status', 'unverified').maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    const { error } = await supabase
      .from('trustbox_reports')
      .update({ status: parsed.data.status, resolved_at: parsed.data.status === 'resolved' ? new Date().toISOString() : null })
      .eq('id', id);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'trustbox.status_changed', targetType: 'trustbox_report', targetId: id, oldValue: { status: current.status }, newValue: parsed.data });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/trustbox/reports/[id]');
  }
}

/** Trvalé smazání podnětu včetně příloh. */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireTrustboxHandler(req, 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const removed = await purgeReports([id]);
    if (!removed) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'trustbox.report_deleted', targetType: 'trustbox_report', targetId: id });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/trustbox/reports/[id]');
  }
}
