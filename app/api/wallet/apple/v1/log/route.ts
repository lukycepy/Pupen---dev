import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';

/** Apple Wallet web service: záznamy chyb ze zařízení se zahazují (žádné osobní údaje se neukládají). */
export async function POST(req: Request) {
  if (!rateLimit(`wallet-log:${getClientIp(req.headers) ?? 'unknown'}`, 60, 60_000).ok) return new NextResponse(null, { status: 429 });
  return new NextResponse(null, { status: 200 });
}
