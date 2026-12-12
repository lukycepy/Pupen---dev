import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getWalletAvailability } from '@/lib/wallet/availability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – zda zobrazovat tlačítka Apple / Google Wallet (jen booleany, žádné detaily konfigurace). */
export async function GET(req: Request) {
  const member = await requireMember(req).then(() => true, () => false);
  const a = await getWalletAvailability({ member });
  return NextResponse.json({ ok: true, apple: a.apple, google: a.google }, { headers: { 'Cache-Control': 'no-store' } });
}
