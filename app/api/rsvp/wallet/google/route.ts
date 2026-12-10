import { NextResponse } from 'next/server';
import { buildGoogleWalletSaveUrl } from '@/lib/tickets/wallet/google';
import { resolveWalletRequest, walletErrorResponse } from '@/lib/tickets/wallet/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/rsvp/wallet/google?token=…&lang=cs[&redirect=1]
 * → `{ ok, url }` s podepsaným odkazem „Add to Google Wallet“, s `redirect=1` přímo 302 (nebo 503 WALLET_NOT_CONFIGURED).
 */
export async function GET(req: Request) {
  try {
    const ctx = await resolveWalletRequest(req, 'wallet_google');
    if (ctx instanceof NextResponse) return ctx;
    const url = buildGoogleWalletSaveUrl(ctx.bundle, ctx.lang);
    if (ctx.url.searchParams.get('redirect') === '1') return NextResponse.redirect(url, 302);
    return NextResponse.json({ ok: true, url }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return walletErrorResponse(error);
  }
}
