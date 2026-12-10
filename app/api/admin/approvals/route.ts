import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/server-auth';
import { loadApprovalQueue } from '@/lib/approvals/queue';

export const dynamic = 'force-dynamic';

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Error';
}

/** GET /api/admin/approvals[?counts=1] – čekající položky podle oprávnění přihlášeného admina. */
export async function GET(req: Request) {
  try {
    const { profile } = await requireAdmin(req);
    const url = new URL(req.url);
    const countsOnly = url.searchParams.get('counts') === '1';
    const queue = await loadApprovalQueue(profile as unknown as Record<string, unknown>, { countsOnly });
    return NextResponse.json({ ok: true, ...queue }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
