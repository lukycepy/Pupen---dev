import { NextResponse } from 'next/server';
import { getWalletAvailability } from '@/lib/wallet/availability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET – zda zobrazovat tlačítka Apple / Google Wallet (jen booleany, žádné detaily konfigurace). */
export async function GET() {
  const a = await getWalletAvailability();
  return NextResponse.json({ ok: true, apple: a.apple, google: a.google }, { headers: { 'Cache-Control': 'no-store' } });
}
