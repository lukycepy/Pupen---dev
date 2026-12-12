import { NextResponse } from 'next/server';
import { guardAnonTrustBox, anonNoStore } from '@/lib/trustbox/anon-guard';
import { submitAnonReport } from '@/lib/trustbox/anon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST { token, code, category, subject, body, lang } → založí šifrovaný podnět, vrátí tajný kód. */
export async function POST(req: Request) {
  const g = await guardAnonTrustBox(req, 'submit', 10);
  if (!g.ok) return g.response;
  const b = g.body;
  const r = await submitAnonReport({
    token: String(b.token || ''),
    code: String(b.code || ''),
    category: String(b.category || 'other'),
    subject: String(b.subject || ''),
    body: String(b.body || ''),
    lang: b.lang === 'en' ? 'en' : 'cs',
  }).catch(() => ({ ok: false as const, code: 'ERROR' }));
  if (!r.ok) return NextResponse.json({ error: r.code }, { status: r.code === 'ERROR' || r.code === 'SAVE_FAILED' ? 500 : 400, headers: anonNoStore });
  return NextResponse.json({ ok: true, secret: r.secret, mailed: r.mailed }, { headers: anonNoStore });
}
