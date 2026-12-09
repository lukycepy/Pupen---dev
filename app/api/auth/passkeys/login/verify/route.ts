import { NextResponse } from 'next/server';
import { verifyAuthenticationResponse, type AuthenticationResponseJSON } from '@simplewebauthn/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { rateLimit, getClientIp } from '@/lib/rate-limit';
import { consumeChallenge, createSessionForUser, getExpectedOrigins, rowToCredential, WebAuthnError, type PasskeyRow } from '@/lib/auth/webauthn';
import { passkeyErrorResponse } from '@/lib/auth/passkey-route-utils';
import { logSecurityEvent } from '@/lib/security/security-events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GENERIC_FAIL = 'Passkey login failed';

/** Krok 2 přihlášení Passkey: ověření podpisu a vydání Supabase session. */
export async function POST(req: Request) {
  const ip = getClientIp(req) || 'unknown';
  let passkeyUserId: string | null = null;
  try {
    const rl = await rateLimit({ bucket: 'passkey_login_verify', key: ip, windowMs: 60_000, max: 10 });
    if (!rl.ok) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });

    const body = (await req.json().catch(() => ({}))) as { challengeId?: unknown; response?: unknown };
    const response = body.response as AuthenticationResponseJSON | undefined;
    if (!response || typeof response !== 'object' || typeof response.id !== 'string') throw new WebAuthnError('Missing response', 400);

    const supabase = getServerSupabase();
    const { challenge, rpID } = await consumeChallenge(supabase, { id: body.challengeId, type: 'authentication' });

    const pkRes = await supabase.from('user_passkeys').select('*').eq('credential_id', response.id).maybeSingle<PasskeyRow>();
    if (pkRes.error) throw pkRes.error;
    const passkey = pkRes.data;
    if (!passkey) throw new WebAuthnError(GENERIC_FAIL, 401);
    passkeyUserId = passkey.user_id;
    if (passkey.rp_id && passkey.rp_id !== rpID) throw new WebAuthnError(GENERIC_FAIL, 401);

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: getExpectedOrigins(rpID),
        expectedRPID: rpID,
        credential: rowToCredential(passkey),
        requireUserVerification: true,
      });
    } catch {
      throw new WebAuthnError(GENERIC_FAIL, 401);
    }
    if (!verification.verified) throw new WebAuthnError(GENERIC_FAIL, 401);

    // Uživatel z userHandle musí sedět s vlastníkem klíče (pokud ho autentizátor poslal).
    const userHandle = response.response?.userHandle;
    if (userHandle) {
      const decoded = Buffer.from(userHandle, 'base64url').toString('utf8');
      if (decoded && decoded !== passkey.user_id) throw new WebAuthnError(GENERIC_FAIL, 401);
    }

    const userRes = await supabase.auth.admin.getUserById(passkey.user_id);
    const authUser = userRes.data?.user;
    if (userRes.error || !authUser?.email) throw new WebAuthnError(GENERIC_FAIL, 401);
    const bannedUntil = (authUser as { banned_until?: string | null }).banned_until;
    if (bannedUntil && Date.parse(bannedUntil) > Date.now()) throw new WebAuthnError('Forbidden', 403);

    const ban = await supabase.rpc('security_is_banned', { ip_text: ip === 'unknown' ? null : ip, identity_id: passkey.user_id });
    if (!ban.error && (ban.data === true || (Array.isArray(ban.data) && ban.data[0] === true))) throw new WebAuthnError('Banned', 403);

    await supabase
      .from('user_passkeys')
      .update({ counter: verification.authenticationInfo.newCounter, last_used_at: new Date().toISOString() })
      .eq('id', passkey.id);

    const session = await createSessionForUser(authUser.email);

    await logSecurityEvent({
      userId: passkey.user_id,
      email: authUser.email,
      event: 'PASSKEY_LOGIN',
      req,
      details: { passkey_id: passkey.id, device_name: passkey.device_name, rp_id: rpID },
    });

    return NextResponse.json(
      {
        ok: true,
        session: {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          expires_in: session.expires_in,
          expires_at: session.expires_at,
          token_type: session.token_type,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: unknown) {
    if (passkeyUserId) {
      await logSecurityEvent({
        userId: passkeyUserId,
        event: 'PASSKEY_LOGIN_FAILED',
        req,
        details: { reason: error instanceof Error ? error.message : 'error' },
      }).catch(() => null);
    }
    return passkeyErrorResponse(error);
  }
}
