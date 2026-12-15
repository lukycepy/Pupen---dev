import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { isValidIpOrCidr } from '@/lib/client-ip';
import { addWhitelistRule, IP_REQUEST_COLUMNS, type IpAccessRequest } from '@/lib/ip-requests-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    action: z.enum(['approve_permanent', 'approve_temp', 'reject']),
    hours: z.number().int().min(1).max(24 * 365).optional(),
  })
  .strict()
  .refine((b) => b.action !== 'approve_temp' || b.hours !== undefined);

/**
 * Vyřízení žádosti o přístup jedním klikem: přidat trvale / na X hodin / zamítnout. Žádost se nejdřív „zabere“
 * (pending → approved/rejected, souběžný druhý klik dostane 409), teprve potom se upraví whitelist; při chybě
 * se žádost vrátí do čekajících.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'settings', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { action, hours } = parsed.data;

    const supabase = getServerSupabase();
    const { data: claimed, error } = await supabase
      .from('ip_access_requests')
      .update({ status: action === 'reject' ? 'rejected' : 'approved', resolved_by: ctx.user.id, resolved_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'pending')
      .select(IP_REQUEST_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    if (!claimed) {
      const { data: exists } = await supabase.from('ip_access_requests').select('id').eq('id', id).maybeSingle();
      return jsonError(exists ? 'invalid_status' : 'not_found', exists ? 409 : 404);
    }
    const request = claimed as IpAccessRequest;

    if (action === 'reject') {
      await logAdminAction(ctx, { action: 'ip_request.rejected', targetType: 'ip_access_request', targetId: id, details: { ip: request.ip_address } });
      return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
    }

    try {
      if (!isValidIpOrCidr(request.ip_address)) throw new Error('invalid_ip');
      const expiresAt = action === 'approve_temp' ? new Date(Date.now() + (hours as number) * 3_600_000).toISOString() : null;
      const { oldValue, newValue } = await addWhitelistRule({ ip: request.ip_address.toLowerCase(), label: request.requester_name, expiresAt, userId: ctx.user.id });
      await logAdminAction(ctx, { action: 'site_setting.updated', targetType: 'site_setting', targetId: 'sandbox.ip_whitelist', oldValue, newValue });
      await logAdminAction(ctx, {
        action: 'ip_request.approved',
        targetType: 'ip_access_request',
        targetId: id,
        details: { ip: request.ip_address, mode: action === 'approve_temp' ? 'temporary' : 'permanent', expires_at: expiresAt },
      });
    } catch (inner) {
      await supabase.from('ip_access_requests').update({ status: 'pending', resolved_by: null, resolved_at: null }).eq('id', id);
      throw inner;
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/ip-requests/[id]');
  }
}
