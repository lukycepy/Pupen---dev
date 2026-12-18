import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { buildPkpass } from '@/lib/apple-wallet';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { appleAuthToken, loadMemberCard } from '@/lib/member-card';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Členská kartička jako Apple Wallet (.pkpass), jen aktivní člen. Bez nastavených certifikátů 404. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const card = await loadMemberCard(ctx.user.id);
    if (!card) return jsonError('not_found', 404);
    const pkpass = await buildPkpass({
      kind: 'member',
      serial: card.serial,
      title: card.name,
      subtitle: card.status,
      barcode: card.barcode,
      extra: [{ key: 'position', label: 'FUNKCE', value: card.position }],
      webService: { url: `${getPublicBaseUrl()}/api/wallet/apple`, token: appleAuthToken(card.serial) },
    });
    if (!pkpass) return jsonError('not_found', 404);
    return new NextResponse(new Uint8Array(pkpass), { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'application/vnd.apple.pkpass', 'Content-Disposition': 'attachment; filename="pupen-clen.pkpass"' } });
  } catch (error) {
    return authErrorResponse(error, 'members/wallet/apple');
  }
}
