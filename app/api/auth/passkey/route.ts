import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from '@simplewebauthn/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { sendMail } from '@/lib/mailer';
import { getPublicBaseUrl, getPublicHost } from '@/lib/public-base-url';
import { rateLimit } from '@/lib/rate-limit';
import { SITE_KEYS, parseAuthMethods } from '@/lib/site-settings';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ok = (body: unknown) => NextResponse.json(body, { headers: NO_STORE_HEADERS });
const db = () => getServerSupabase();
const rp = () => ({ rpID: getPublicHost(), origin: new URL(getPublicBaseUrl()).origin });

async function enabled(): Promise<boolean> {
  const { data } = await db().from('site_settings').select('value').eq('key', SITE_KEYS.authMethods).maybeSingle();
  return parseAuthMethods(data?.value).passkeys;
}

async function newChallenge(challenge: string, userId: string | null): Promise<string> {
  await db().from('passkey_challenges').delete().lt('expires_at', new Date().toISOString());
  const { data, error } = await db().from('passkey_challenges').insert({ challenge, user_id: userId }).select('id').single();
  if (error) throw error;
  return data.id;
}
/** Výzva jde použít jen jednou: smaže se už při vyzvednutí. */
async function takeChallenge(id: string): Promise<{ challenge: string; user_id: string | null } | null> {
  const { data } = await db().from('passkey_challenges').delete().eq('id', id).gt('expires_at', new Date().toISOString()).select('challenge, user_id');
  return data?.[0] ?? null;
}

/** Vlastní passkeys přihlášeného. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const { data, error } = await db().from('passkeys').select('id, name, created_at, last_used_at').eq('user_id', ctx.user.id).order('created_at');
    if (error) throw error;
    return ok({ enabled: await enabled(), passkeys: data });
  } catch (error) {
    return authErrorResponse(error, 'auth/passkey');
  }
}

const response = z.looseObject({ id: z.string().min(10).max(1500), rawId: z.string(), type: z.literal('public-key'), response: z.looseObject({ clientDataJSON: z.string() }) });
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('register-options') }),
  z.object({ action: z.literal('register-verify'), challenge: uuidSchema, name: z.string().trim().max(60), response }),
  z.object({ action: z.literal('delete'), id: uuidSchema }),
  z.object({ action: z.literal('login-options') }),
  z.object({ action: z.literal('login-verify'), challenge: uuidSchema, response }),
]);

export async function POST(req: Request) {
  try {
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const b = parsed.data;
    if (!rateLimit(`passkey:${getClientIp(req.headers) ?? 'unknown'}`, 30, 600_000).ok) return jsonError('rate_limited', 429);

    if (b.action === 'login-options') {
      if (!(await enabled())) return jsonError('not_found', 404);
      // Bez seznamu účtů: zařízení samo nabídne uložené klíče, takže nejde zjišťovat, kdo je má.
      const options = await generateAuthenticationOptions({ rpID: rp().rpID, userVerification: 'required' });
      return ok({ options, challenge: await newChallenge(options.challenge, null) });
    }
    if (b.action === 'login-verify') {
      if (!(await enabled())) return jsonError('not_found', 404);
      const challenge = await takeChallenge(b.challenge);
      const { data: key } = await db().from('passkeys').select('id, user_id, credential_id, public_key, counter').eq('credential_id', b.response.id).maybeSingle();
      if (!challenge || challenge.user_id || !key) return jsonError('invalid_credentials', 401);
      const result = await verifyAuthenticationResponse({
        response: b.response as unknown as AuthenticationResponseJSON,
        expectedChallenge: challenge.challenge,
        expectedOrigin: rp().origin,
        expectedRPID: rp().rpID,
        requireUserVerification: true,
        credential: { id: key.credential_id, publicKey: new Uint8Array(Buffer.from(key.public_key, 'base64url')), counter: Number(key.counter) },
      }).catch(() => null);
      if (!result?.verified) return jsonError('invalid_credentials', 401);
      const profile = (await db().from('profiles').select('email, is_active').eq('id', key.user_id).maybeSingle()).data;
      if (!profile?.is_active) return jsonError('invalid_credentials', 401);
      const user = (await db().auth.admin.getUserById(key.user_id)).data.user;
      if (!user?.email) return jsonError('invalid_credentials', 401);
      // Jednorázový token pro supabase-js; e-mail se neposílá. Vzniklá session je aal1, 2FA adminů dál platí.
      const link = await db().auth.admin.generateLink({ type: 'magiclink', email: user.email });
      if (link.error || !link.data.properties?.hashed_token) throw link.error ?? new Error('bez tokenu');
      await db().from('passkeys').update({ counter: result.authenticationInfo.newCounter, last_used_at: new Date().toISOString() }).eq('id', key.id);
      return ok({ token_hash: link.data.properties.hashed_token });
    }

    const ctx = await requireUser(req);
    if (b.action === 'delete') {
      const { error } = await db().from('passkeys').delete().eq('id', b.id).eq('user_id', ctx.user.id);
      if (error) throw error;
      return ok({ ok: true });
    }
    // Účet s povinným 2FA musí před přidáním klíče druhý faktor projít.
    if (!(await enabled()) || (ctx.profile as { mfa_pending?: boolean }).mfa_pending) return jsonError('forbidden', 403);
    if (b.action === 'register-options') {
      const { data: existing } = await db().from('passkeys').select('credential_id').eq('user_id', ctx.user.id);
      if ((existing?.length ?? 0) >= 10) return jsonError('conflict', 409);
      const options = await generateRegistrationOptions({
        rpName: 'Pupen',
        rpID: rp().rpID,
        userName: ctx.user.email ?? ctx.user.id,
        userID: new TextEncoder().encode(ctx.user.id),
        excludeCredentials: (existing ?? []).map((k) => ({ id: k.credential_id })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
      return ok({ options, challenge: await newChallenge(options.challenge, ctx.user.id) });
    }
    const challenge = await takeChallenge(b.challenge);
    if (!challenge || challenge.user_id !== ctx.user.id) return jsonError('invalid_input', 400);
    const result = await verifyRegistrationResponse({
      response: b.response as unknown as RegistrationResponseJSON,
      expectedChallenge: challenge.challenge,
      expectedOrigin: rp().origin,
      expectedRPID: rp().rpID,
      requireUserVerification: true,
    }).catch(() => null);
    if (!result?.verified) return jsonError('invalid_input', 400);
    const { credential } = result.registrationInfo;
    const { error } = await db().from('passkeys').insert({ user_id: ctx.user.id, credential_id: credential.id, public_key: Buffer.from(credential.publicKey).toString('base64url'), counter: credential.counter, transports: credential.transports ?? [], name: b.name });
    if (error) return jsonError('conflict', 409);
    if (ctx.user.email) await sendMail({ to: [ctx.user.email], subject: 'Pupen: k účtu byl přidán passkey', text: 'K tvému účtu byl právě přidán nový přístupový klíč (passkey). Pokud jsi to nebyl(a) ty, smaž ho na stránce Ochrana osobních údajů a změň si heslo.' }).catch((e) => console.error('[passkey] e-mail:', e instanceof Error ? e.message : e));
    return ok({ ok: true });
  } catch (error) {
    return authErrorResponse(error, 'auth/passkey');
  }
}
