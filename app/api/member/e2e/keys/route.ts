import { NextResponse } from 'next/server';
import { e2eContext, e2eError, isUuid, serverFingerprint } from '@/lib/e2e/server';
import { FINGERPRINT_RE, sanitizePublicJwk } from '@/lib/e2e/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?ids=a,b – veřejné klíče (JWK + otisk) vybraných uživatelů; bez `ids` vlastní klíč. */
export async function GET(req: Request) {
  const ctx = await e2eContext(req);
  if (ctx instanceof Response) return ctx;
  try {
    const raw = new URL(req.url).searchParams.get('ids');
    const ids = raw ? raw.split(',').filter(isUuid).slice(0, 50) : [ctx.userId];
    if (!ids.length) return NextResponse.json({ ok: true, keys: [] });
    const res = await ctx.rls.from('user_e2e_keys').select('user_id, public_key_jwk, fingerprint, updated_at').in('user_id', ids);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, keys: res.data || [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return e2eError(e);
  }
}

/** PUT { publicJwk, fingerprint } – zveřejní vlastní veřejný klíč (privátní složka je odmítnuta). */
export async function PUT(req: Request) {
  const ctx = await e2eContext(req);
  if (ctx instanceof Response) return ctx;
  try {
    const body = (await req.json().catch(() => ({}))) as { publicJwk?: unknown; fingerprint?: unknown };
    const jwk = sanitizePublicJwk(body.publicJwk);
    const fp = String(body.fingerprint || '');
    if (!jwk || !FINGERPRINT_RE.test(fp) || serverFingerprint(jwk) !== fp) {
      return NextResponse.json({ ok: false, error: 'E2E_BAD_KEY' }, { status: 400 });
    }
    const res = await ctx.rls
      .from('user_e2e_keys')
      .upsert({ user_id: ctx.userId, public_key_jwk: jwk, fingerprint: fp, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, fingerprint: fp });
  } catch (e) {
    return e2eError(e);
  }
}
