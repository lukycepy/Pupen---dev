import { NextResponse } from 'next/server';
import { providerUnavailable } from '@/lib/wallet/http';
import { buildApplePkpass } from '@/lib/tickets/wallet/apple';
import { resolveWalletRequest, walletErrorResponse } from '@/lib/tickets/wallet/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/rsvp/wallet/apple?token=…&lang=cs → `.pkpass` (nebo 503 WALLET_NOT_CONFIGURED). */
export async function GET(req: Request) {
  try {
    const ctx = await resolveWalletRequest(req, 'wallet_apple');
    if (ctx instanceof NextResponse) return ctx;
    const unavailable = await providerUnavailable('apple', { email: ctx.bundle.rsvp.email });
    if (unavailable) return unavailable;
    const pkpass = await buildApplePkpass(ctx.bundle, ctx.lang);
    return new NextResponse(new Uint8Array(pkpass), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.apple.pkpass',
        'Content-Disposition': `attachment; filename="pupen-ticket.pkpass"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return walletErrorResponse(error);
  }
}
