import { NextResponse } from 'next/server';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { rateLimit, getClientIp } from '@/lib/rate-limit';
import { resolveRpId, storeChallenge } from '@/lib/auth/webauthn';
import { passkeyErrorResponse } from '@/lib/auth/passkey-route-utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Krok 1 přihlášení Passkey. Bez e-mailu (discoverable credentials) – server tak neprozrazuje,
 * zda má daný účet Passkey.
 */
export async function POST(req: Request) {
  try {
    const ip = getClientIp(req) || 'unknown';
    const rl = await rateLimit({ bucket: 'passkey_login_options', key: ip, windowMs: 60_000, max: 30 });
    if (!rl.ok) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });

    const rpID = resolveRpId(req);
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: [] });
    const challengeId = await storeChallenge(getServerSupabase(), { challenge: options.challenge, type: 'authentication', rpID });
    return NextResponse.json({ ok: true, challengeId, options }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    return passkeyErrorResponse(error);
  }
}
