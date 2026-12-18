import { NextResponse } from 'next/server';
import { applePassType } from '@/lib/apple-wallet';
import { userIdFromSerial } from '@/lib/member-card';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Apple Wallet web service: které pasy zařízení se od `passesUpdatedSince` změnily. Odpověď obsahuje jen sériová čísla
 * pasů registrovaných právě tímto zařízením (id zařízení je tajné, jako u ostatních volání).
 */
export async function GET(req: Request, { params }: { params: Promise<{ deviceId: string; passType: string }> }) {
  const { deviceId, passType } = await params;
  if (passType !== applePassType()) return new NextResponse(null, { status: 404 });
  const since = new URL(req.url).searchParams.get('passesUpdatedSince');
  const db = getServerSupabase();
  const { data: regs } = await db.from('wallet_devices').select('serial').eq('device_id', deviceId).eq('pass_type', passType);
  const serials = (regs ?? []).map((r) => r.serial as string);
  if (!serials.length) return new NextResponse(null, { status: 204 });
  const ids = serials.map(userIdFromSerial).filter((x): x is string => !!x);
  let q = db.from('wallet_passes').select('user_id, updated_at').in('user_id', ids);
  const sinceDate = since ? new Date(since) : null;
  if (sinceDate && !Number.isNaN(sinceDate.getTime())) q = q.gt('updated_at', sinceDate.toISOString());
  const { data: changed } = await q;
  if (!changed?.length) return new NextResponse(null, { status: 204 });
  const last = changed.map((c) => c.updated_at as string).sort().at(-1) as string;
  return NextResponse.json({ serialNumbers: changed.map((c) => `member_${c.user_id}`), lastUpdated: last }, { headers: { 'Cache-Control': 'no-store' } });
}
