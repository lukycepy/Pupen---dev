import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireUser } from '@/lib/auth';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { appleWalletEnabled } from '@/lib/apple-wallet';
import { loadMemberCard } from '@/lib/member-card';
import { memberWalletLink } from '@/lib/wallet';
import { loadWalletConfig } from '@/lib/wallet-config-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Odkaz pro uložení vlastní členské kartičky do Google Wallet (MEM-009) podle šablony z administrace; `.pkpass` je vždy dostupný, když je nastavený Apple certifikát. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const card = await loadMemberCard(ctx.user.id);
    const url = card ? memberWalletLink(card, await loadWalletConfig(), getPublicBaseUrl()) : null;
    return NextResponse.json({ url, apple: card ? appleWalletEnabled() : false }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/wallet');
  }
}
