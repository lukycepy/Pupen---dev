import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/server-auth';
import { getWalletConfigStatus } from '@/lib/tickets/wallet/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – stav Apple/Google Wallet a podpisu QR. Jen názvy proměnných a přítomnost souborů, žádné hodnoty. */
export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return NextResponse.json({ ok: true, ...getWalletConfigStatus() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Error';
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
