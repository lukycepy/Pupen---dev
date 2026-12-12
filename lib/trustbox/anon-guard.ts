import { NextResponse } from 'next/server';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { isSameSiteRequest } from '@/lib/request-origin';
import { moduleApiGuard } from '@/lib/site/modules-server';
import { anonymousRateKey, isAnonTrustBoxConfigured } from '@/lib/trustbox/anon-crypto';
import { ANON_MODULE_ID } from '@/lib/trustbox/anon';

/**
 * Guard veřejných endpointů anonymní schránky: modul zapnutý, klíč nastavený, same-site
 * a rate limit podle HMAC(IP) s denní solí – IP se nikam neukládá ani neloguje.
 */
export async function guardAnonTrustBox(req: Request, bucket: string, max: number): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: Response }> {
  const blocked = await moduleApiGuard(req, ANON_MODULE_ID);
  if (blocked) return { ok: false, response: blocked };
  if (!isAnonTrustBoxConfigured()) return { ok: false, response: NextResponse.json({ error: 'TRUSTBOX_NOT_CONFIGURED' }, { status: 503 }) };
  if (!isSameSiteRequest(req)) return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  const rl = await rateLimit({ bucket: `tb_anon_${bucket}`, key: anonymousRateKey(getClientIp(req) || 'unknown'), windowMs: 10 * 60_000, max });
  if (!rl.ok) return { ok: false, response: NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.retryAfterMs / 1000)) } }) };
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, response: NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 }) };
  return { ok: true, body };
}

export const anonNoStore = { 'Cache-Control': 'no-store' };
