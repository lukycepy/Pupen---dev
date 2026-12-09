import { NextResponse } from 'next/server';
import { generateRegistrationOptions } from '@simplewebauthn/server';
import { requireUser } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { rateLimit } from '@/lib/rate-limit';
import { resolveRpId, storeChallenge, WEBAUTHN_RP_NAME } from '@/lib/auth/webauthn';
import { passkeyErrorResponse, passkeyReadOnlyBlock } from '@/lib/auth/passkey-route-utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_PASSKEYS_PER_USER = 10;

/** Krok 1 registrace Passkey (přihlášený uživatel). */
export async function POST(req: Request) {
  try {
    const blocked = await passkeyReadOnlyBlock();
    if (blocked) return blocked;

    const user = await requireUser(req);
    const rl = await rateLimit({ bucket: 'passkey_register', key: user.id, windowMs: 60_000, max: 10 });
    if (!rl.ok) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });

    const rpID = resolveRpId(req);
    const supabase = getServerSupabase();
    const existing = await supabase.from('user_passkeys').select('credential_id, transports').eq('user_id', user.id);
    if (existing.error) throw existing.error;
    const rows = (existing.data || []) as Array<{ credential_id: string; transports: string[] | null }>;
    if (rows.length >= MAX_PASSKEYS_PER_USER) {
      return NextResponse.json({ error: `Maximum ${MAX_PASSKEYS_PER_USER} passkeys` }, { status: 400 });
    }

    const email = String(user.email || '').trim().toLowerCase();
    const displayName = String(user.user_metadata?.full_name || email || 'Pupen');
    const options = await generateRegistrationOptions({
      rpName: WEBAUTHN_RP_NAME,
      rpID,
      userID: new TextEncoder().encode(user.id),
      userName: email || user.id,
      userDisplayName: displayName,
      attestationType: 'none',
      excludeCredentials: rows.map((r) => ({ id: r.credential_id, transports: (r.transports || []) as any })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
    });

    const challengeId = await storeChallenge(supabase, { challenge: options.challenge, type: 'registration', rpID, userId: user.id, email: email || null });
    return NextResponse.json({ ok: true, challengeId, options }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    return passkeyErrorResponse(error);
  }
}
