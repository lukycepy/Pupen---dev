import { NextResponse } from 'next/server';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { e2eContext, e2eError, isActiveMember, isUuid } from '@/lib/e2e/server';
import { CIPHERTEXT_B64_RE, FINGERPRINT_RE, IV_B64_RE } from '@/lib/e2e/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COLS = 'id, sender_id, recipient_id, ciphertext, iv, sender_key_fingerprint, created_at';

/** GET ?with=<uuid>[&after=<iso>] – šifrované zprávy konverzace (nejnovějších 200, chronologicky). */
export async function GET(req: Request) {
  const ctx = await e2eContext(req);
  if (ctx instanceof Response) return ctx;
  try {
    const url = new URL(req.url);
    const peer = url.searchParams.get('with');
    if (!isUuid(peer)) return NextResponse.json({ ok: false, error: 'BAD_INPUT' }, { status: 400 });
    const after = url.searchParams.get('after');
    let q = ctx.rls
      .from('e2e_chat_messages')
      .select(COLS)
      .or(`and(sender_id.eq.${ctx.userId},recipient_id.eq.${peer}),and(sender_id.eq.${peer},recipient_id.eq.${ctx.userId})`)
      .order('created_at', { ascending: false })
      .limit(200);
    if (after && !Number.isNaN(Date.parse(after))) q = q.gt('created_at', new Date(after).toISOString());
    const res = await q;
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, messages: (res.data || []).reverse() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return e2eError(e);
  }
}

/** POST { recipientId, ciphertext, iv, senderKeyFingerprint } – uloží jen šifrovaný obsah. */
export async function POST(req: Request) {
  const ctx = await e2eContext(req);
  if (ctx instanceof Response) return ctx;
  try {
    const rl = await rateLimit({ bucket: 'e2e_send', key: `${ctx.userId}:${getClientIp(req) || ''}`, windowMs: 60_000, max: 60 });
    if (!rl.ok) return NextResponse.json({ ok: false, error: 'RATE_LIMIT' }, { status: 429 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const recipientId = b.recipientId;
    const ciphertext = String(b.ciphertext || '');
    const iv = String(b.iv || '');
    const fp = String(b.senderKeyFingerprint || '');
    if (!isUuid(recipientId) || recipientId === ctx.userId || !IV_B64_RE.test(iv) || !FINGERPRINT_RE.test(fp) || ciphertext.length < 16 || ciphertext.length > 16384 || !CIPHERTEXT_B64_RE.test(ciphertext)) {
      return NextResponse.json({ ok: false, error: 'BAD_INPUT' }, { status: 400 });
    }
    const own = await ctx.rls.from('user_e2e_keys').select('fingerprint').eq('user_id', ctx.userId).maybeSingle();
    if (!own.data || own.data.fingerprint !== fp) return NextResponse.json({ ok: false, error: 'E2E_KEY_MISMATCH' }, { status: 409 });
    if (!(await isActiveMember(recipientId))) return NextResponse.json({ ok: false, error: 'RECIPIENT_NOT_MEMBER' }, { status: 404 });
    const res = await ctx.rls
      .from('e2e_chat_messages')
      .insert([{ sender_id: ctx.userId, recipient_id: recipientId, ciphertext, iv, sender_key_fingerprint: fp }])
      .select(COLS)
      .single();
    if (res.error) throw res.error;
    return NextResponse.json({ ok: true, message: res.data });
  } catch (e) {
    return e2eError(e);
  }
}
