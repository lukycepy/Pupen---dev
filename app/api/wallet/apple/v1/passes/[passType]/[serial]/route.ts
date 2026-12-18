import { NextResponse } from 'next/server';
import { applePassType, buildPkpass } from '@/lib/apple-wallet';
import { appleAuthToken, applePassAuthorized, loadMemberCard, userIdFromSerial } from '@/lib/member-card';
import { getPublicBaseUrl } from '@/lib/public-base-url';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Apple Wallet web service: aktuální verze členské kartičky (autorizace tokenem pasu). */
export async function GET(req: Request, { params }: { params: Promise<{ passType: string; serial: string }> }) {
  const { passType, serial } = await params;
  const uid = userIdFromSerial(serial);
  if (!uid || passType !== applePassType()) return new NextResponse(null, { status: 404 });
  if (!applePassAuthorized(req, serial)) return new NextResponse(null, { status: 401 });
  const card = await loadMemberCard(uid);
  if (!card) return new NextResponse(null, { status: 404 });
  const pkpass = await buildPkpass({ kind: 'member', serial: card.serial, title: card.name, subtitle: card.status, barcode: card.barcode, extra: [{ key: 'position', label: 'FUNKCE', value: card.position }], webService: { url: `${getPublicBaseUrl()}/api/wallet/apple`, token: appleAuthToken(card.serial) } });
  if (!pkpass) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(pkpass), { headers: { 'Content-Type': 'application/vnd.apple.pkpass', 'Cache-Control': 'no-store', 'Last-Modified': new Date().toUTCString() } });
}
