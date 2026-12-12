import { NextResponse } from 'next/server';
import { e2eContext, e2eError } from '@/lib/e2e/server';
import { FINGERPRINT_RE } from '@/lib/e2e/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** GET – vlastní záloha privátního klíče (šifrovaná heslem; server ji nedokáže otevřít). */
export async function GET(req: Request) {
  const ctx = await e2eContext(req);
  if (ctx instanceof Response) return ctx;
  try {
    const res = await ctx.rls.from('user_e2e_key_backups').select('fingerprint, salt, iv, iterations, ciphertext, updated_at').eq('user_id', ctx.userId).maybeSingle();
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, backup: res.data ? { v: 1, ...res.data } : null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return e2eError(e);
  }
}

/** PUT { fingerprint, salt, iv, iterations, ciphertext } – uloží / přepíše zálohu. */
export async function PUT(req: Request) {
  const ctx = await e2eContext(req);
  if (ctx instanceof Response) return ctx;
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const iterations = Number(b.iterations);
    const ok =
      FINGERPRINT_RE.test(String(b.fingerprint || '')) &&
      [b.salt, b.iv, b.ciphertext].every((v) => typeof v === 'string' && B64.test(v)) &&
      String(b.ciphertext).length <= 8192 &&
      Number.isInteger(iterations) && iterations >= 100_000 && iterations <= 5_000_000;
    if (!ok) return NextResponse.json({ ok: false, error: 'E2E_BAD_BACKUP' }, { status: 400 });
    const res = await ctx.rls.from('user_e2e_key_backups').upsert(
      { user_id: ctx.userId, fingerprint: b.fingerprint, salt: b.salt, iv: b.iv, iterations, ciphertext: b.ciphertext, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    );
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return e2eError(e);
  }
}

/** DELETE – smaže zálohu ze serveru. */
export async function DELETE(req: Request) {
  const ctx = await e2eContext(req);
  if (ctx instanceof Response) return ctx;
  try {
    const res = await ctx.rls.from('user_e2e_key_backups').delete().eq('user_id', ctx.userId);
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return e2eError(e);
  }
}
