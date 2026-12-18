import { NextResponse } from 'next/server';
import { z } from 'zod';
import { applePassType } from '@/lib/apple-wallet';
import { applePassAuthorized, userIdFromSerial } from '@/lib/member-card';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type P = { params: Promise<{ deviceId: string; passType: string; serial: string }> };
const Body = z.object({ pushToken: z.string().min(1).max(200) });

/** Apple Wallet web service: registrace zařízení k pasu (ověřeno tokenem pasu, bez přihlášení uživatele). */
export async function POST(req: Request, { params }: P) {
  const { deviceId, passType, serial } = await params;
  if (!userIdFromSerial(serial) || passType !== applePassType()) return new NextResponse(null, { status: 404 });
  if (!applePassAuthorized(req, serial)) return new NextResponse(null, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || deviceId.length > 100) return new NextResponse(null, { status: 400 });
  const { error } = await getServerSupabase().from('wallet_devices').upsert({ device_id: deviceId, serial, pass_type: passType, push_token: parsed.data.pushToken }, { onConflict: 'device_id,serial' });
  return new NextResponse(null, { status: error ? 500 : 201 });
}

export async function DELETE(req: Request, { params }: P) {
  const { deviceId, passType, serial } = await params;
  if (!userIdFromSerial(serial) || passType !== applePassType()) return new NextResponse(null, { status: 404 });
  if (!applePassAuthorized(req, serial)) return new NextResponse(null, { status: 401 });
  await getServerSupabase().from('wallet_devices').delete().match({ device_id: deviceId, serial });
  return new NextResponse(null, { status: 200 });
}
