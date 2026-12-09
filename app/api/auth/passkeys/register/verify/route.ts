import { NextResponse } from 'next/server';
import { verifyRegistrationResponse, type RegistrationResponseJSON } from '@simplewebauthn/server';
import { requireUser } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { consumeChallenge, getExpectedOrigins, guessDeviceName, PASSKEY_PUBLIC_COLUMNS, toBase64Url, WebAuthnError } from '@/lib/auth/webauthn';
import { passkeyErrorResponse, passkeyReadOnlyBlock } from '@/lib/auth/passkey-route-utils';
import { recordSecurityEvent } from '@/lib/security/security-events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Krok 2 registrace Passkey: ověření odpovědi autentizátoru a uložení klíče. */
export async function POST(req: Request) {
  try {
    const blocked = await passkeyReadOnlyBlock();
    if (blocked) return blocked;

    const user = await requireUser(req);
    const body = (await req.json().catch(() => ({}))) as { challengeId?: unknown; response?: unknown; deviceName?: unknown };
    const response = body.response as RegistrationResponseJSON | undefined;
    if (!response || typeof response !== 'object' || typeof response.id !== 'string') throw new WebAuthnError('Missing response', 400);

    const supabase = getServerSupabase();
    const { challenge, rpID } = await consumeChallenge(supabase, { id: body.challengeId, type: 'registration', userId: user.id });

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: getExpectedOrigins(rpID),
        expectedRPID: rpID,
        requireUserVerification: false,
      });
    } catch (e) {
      throw new WebAuthnError(e instanceof Error ? e.message : 'Verification failed', 400);
    }
    if (!verification.verified || !verification.registrationInfo) throw new WebAuthnError('Verification failed', 400);

    const info = verification.registrationInfo;
    const deviceName = (typeof body.deviceName === 'string' && body.deviceName.trim() ? body.deviceName.trim() : guessDeviceName(req)).slice(0, 80);

    const ins = await supabase
      .from('user_passkeys')
      .insert([
        {
          user_id: user.id,
          credential_id: info.credential.id,
          public_key: toBase64Url(info.credential.publicKey),
          counter: info.credential.counter || 0,
          transports: info.credential.transports || [],
          device_name: deviceName,
          device_type: info.credentialDeviceType,
          backed_up: !!info.credentialBackedUp,
          rp_id: rpID,
        },
      ])
      .select(PASSKEY_PUBLIC_COLUMNS)
      .single();
    if (ins.error) {
      if (String(ins.error.code) === '23505') throw new WebAuthnError('This passkey is already registered', 409);
      throw ins.error;
    }

    await recordSecurityEvent({
      userId: user.id,
      email: user.email || null,
      event: 'PASSKEY_REGISTERED',
      req,
      details: { passkey_id: ins.data.id, device_name: deviceName, rp_id: rpID },
      detailCs: `Zařízení: ${deviceName}`,
      detailEn: `Device: ${deviceName}`,
    });

    return NextResponse.json({ ok: true, passkey: ins.data });
  } catch (error: unknown) {
    return passkeyErrorResponse(error);
  }
}
