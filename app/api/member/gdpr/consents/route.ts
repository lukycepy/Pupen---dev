import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server-auth';
import { guardPublicJsonPost } from '@/lib/public-post-guard';
import { getServerSupabase } from '@/lib/supabase-server';
import { GDPR_CONSENT_TYPES, PRIVACY_POLICY_VERSION, REVOCABLE_CONSENTS, currentConsentState, isConsentType, listConsents, recordConsent } from '@/lib/gdpr/consents';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function err(e: any) {
  const status = e?.message === 'Unauthorized' ? 401 : e?.message === 'Forbidden' ? 403 : 500;
  return NextResponse.json({ error: status === 500 ? 'Error' : e.message }, { status });
}

/** GET – moje souhlasy (aktuální stav + historie). */
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const history = await listConsents(user.id);
    return NextResponse.json(
      { ok: true, policyVersion: PRIVACY_POLICY_VERSION, types: GDPR_CONSENT_TYPES, revocable: REVOCABLE_CONSENTS, current: currentConsentState(history), history: history.slice(0, 100) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    return err(e);
  }
}

/** POST { consent_type, granted } – udělení / odvolání souhlasu (nový záznam, historie se nepřepisuje). */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const g = await guardPublicJsonPost(req, { keyPrefix: `gdpr_consent:${user.id}`, windowMs: 60_000, max: 30, honeypot: false });
    if (!g.ok) return g.response;
    const b = (g.body || {}) as Record<string, unknown>;
    if (!isConsentType(b.consent_type) || typeof b.granted !== 'boolean') return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    if (b.consent_type === 'privacy_policy' && !b.granted) return NextResponse.json({ error: 'NOT_REVOCABLE' }, { status: 400 });
    const row = await recordConsent(user.id, b.consent_type, b.granted);
    if (b.consent_type === 'marketing_email') {
      await getServerSupabase().from('profiles').update({ marketing_consent: b.granted, marketing_consent_at: new Date().toISOString() }).eq('id', user.id);
    }
    return NextResponse.json({ ok: true, consent: row });
  } catch (e) {
    return err(e);
  }
}
