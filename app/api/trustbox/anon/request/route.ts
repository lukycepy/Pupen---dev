import { NextResponse } from 'next/server';
import { guardAnonTrustBox, anonNoStore } from '@/lib/trustbox/anon-guard';
import { startAnonVerification } from '@/lib/trustbox/anon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { email, lang } → ověřovací kód na *.czu.cz (platnost 5 min). Bez logování e-mailu. */
export async function POST(req: Request) {
  const g = await guardAnonTrustBox(req, 'request', 5);
  if (!g.ok) return g.response;
  const lang = g.body.lang === 'en' ? 'en' : 'cs';
  const r = await startAnonVerification(String(g.body.email || ''), lang).catch(() => ({ ok: false as const, code: 'ERROR' }));
  if (!r.ok) return NextResponse.json({ error: r.code }, { status: r.code === 'EMAIL_NOT_CZU' ? 400 : 502, headers: anonNoStore });
  return NextResponse.json({ ok: true, token: r.token, ttlSeconds: 300 }, { headers: anonNoStore });
}
