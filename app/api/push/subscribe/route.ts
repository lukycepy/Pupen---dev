import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server-auth';
import { routeError } from '@/lib/http/route-error';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';
import { getPushConfig, isAllowedPushEndpoint, type PushSubscriptionInput } from '@/lib/push/send';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const KEY_RE = /^[A-Za-z0-9_-]{16,200}={0,2}$/;

/** GET → { enabled, publicKey } – zda je Web Push na serveru nastavený (VAPID). */
export async function GET() {
  const cfg = getPushConfig();
  return NextResponse.json({ ok: true, enabled: !!cfg, publicKey: cfg?.publicKey || null }, { headers: NO_STORE });
}

/** POST { subscription: PushSubscriptionJSON } – uloží odběr přihlášeného uživatele. */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    if (!getPushConfig()) return NextResponse.json({ error: 'PUSH_DISABLED' }, { status: 503, headers: NO_STORE });
    const rl = await rateLimit({ bucket: 'push_subscribe', key: user.id || getClientIp(req) || 'unknown', windowMs: 60_000, max: 10 });
    if (!rl.ok) return NextResponse.json({ error: 'TOO_MANY' }, { status: 429 });
    const b = (await req.json().catch(() => ({}))) as { subscription?: PushSubscriptionInput };
    const sub = b.subscription;
    const p256dh = String(sub?.keys?.p256dh || '');
    const auth = String(sub?.keys?.auth || '');
    if (!sub || !isAllowedPushEndpoint(sub.endpoint) || !KEY_RE.test(p256dh) || !KEY_RE.test(auth)) {
      return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    }
    const r = await getServerSupabase()
      .from('push_subscriptions')
      .upsert(
        { user_id: user.id, endpoint: sub.endpoint, p256dh, auth, user_agent: (req.headers.get('user-agent') || '').slice(0, 300), failed_count: 0 },
        { onConflict: 'endpoint' },
      );
    if (r.error) throw r.error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (e) {
    return routeError(e);
  }
}

/** DELETE { endpoint } – odhlásí odběr (jen vlastní). */
export async function DELETE(req: Request) {
  try {
    const user = await requireUser(req);
    const b = (await req.json().catch(() => ({}))) as { endpoint?: unknown };
    if (typeof b.endpoint !== 'string' || b.endpoint.length > 1000) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    const r = await getServerSupabase().from('push_subscriptions').delete().eq('user_id', user.id).eq('endpoint', b.endpoint);
    if (r.error) throw r.error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (e) {
    return routeError(e);
  }
}
