import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse } from '@/lib/auth';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireTrustboxHandler } from '@/lib/trustbox-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Seznam ověřených podnětů bez obsahu (jen pro pověřené řešitele, ADM-005). */
export async function GET(req: Request) {
  try {
    const ctx = await requireTrustboxHandler(req, 'view');
    const { data, error } = await getServerSupabase()
      .from('trustbox_reports')
      .select('id, label, status, category, created_at, last_reporter_at, last_staff_at, resolved_at')
      .neq('status', 'unverified')
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) throw error;
    return NextResponse.json({ items: data ?? [], canEdit: effectiveAccess(ctx.profile, 'trustbox') === 'edit' }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/trustbox/reports');
  }
}
