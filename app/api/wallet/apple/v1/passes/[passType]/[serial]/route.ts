import { NextResponse } from 'next/server';
import { applePassType, buildMemberPkpass } from '@/lib/apple-wallet';
import { appleAuthToken, applePassAuthorized, loadMemberCard, userIdFromSerial } from '@/lib/member-card';
import { getServerSupabase } from '@/lib/supabase-server';
import { loadWalletConfig } from '@/lib/wallet-config-server';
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
  const db = getServerSupabase();
  const { data: meta } = await db.from('wallet_passes').select('updated_at').eq('user_id', uid).maybeSingle();
  const modified = meta?.updated_at ? new Date(meta.updated_at as string) : null;
  if (modified) modified.setMilliseconds(0);
  const since = req.headers.get('if-modified-since');
  if (modified && since && Date.parse(since) >= modified.getTime()) return new NextResponse(null, { status: 304 });
  const pkpass = await buildMemberPkpass(card, await loadWalletConfig(), { url: `${getPublicBaseUrl()}/api/wallet/apple`, token: appleAuthToken(card.serial) });
  if (!pkpass) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(pkpass), { headers: { 'Content-Type': 'application/vnd.apple.pkpass', 'Cache-Control': 'no-store', 'Last-Modified': (modified ?? new Date()).toUTCString() } });
}
