import { NextResponse } from 'next/server';
import { buildSignedTicketValidateUrl, signTicketToken } from '@/lib/tickets/signing';
import { getAppleWalletStatus, getGoogleWalletStatus } from '@/lib/tickets/wallet/config';
import { resolveWalletRequest, walletErrorResponse } from '@/lib/tickets/wallet/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/rsvp/wallet?token=…&lang=cs
 * Podepsaný obsah QR kódu vstupenky + dostupnost Apple/Google Wallet (pro členskou sekci).
 */
export async function GET(req: Request) {
  try {
    const ctx = await resolveWalletRequest(req, 'wallet_info');
    if (ctx instanceof NextResponse) return ctx;
    const { bundle, lang } = ctx;
    const q = `token=${encodeURIComponent(bundle.token)}&lang=${lang}`;
    const apple = getAppleWalletStatus().configured;
    const google = getGoogleWalletStatus().configured;
    return NextResponse.json(
      {
        ok: true,
        status: bundle.rsvp.status,
        signedToken: signTicketToken(bundle.token),
        validateUrl: buildSignedTicketValidateUrl(bundle.token, lang),
        apple: { available: apple, url: apple ? `/api/rsvp/wallet/apple?${q}` : null },
        google: { available: google, url: google ? `/api/rsvp/wallet/google?${q}&redirect=1` : null },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return walletErrorResponse(error);
  }
}
