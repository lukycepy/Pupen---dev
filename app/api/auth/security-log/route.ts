import { NextResponse } from 'next/server';
import { requireUser, getBearerToken } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { guardPublicJsonPost } from '@/lib/public-post-guard';

const ALLOWED_EVENTS = new Set([
  'MFA_ENROLL_START',
  // MFA_ENABLED / MFA_DISABLED / PASSKEY_* zapisuje server (/api/auth/security/mfa-event, /api/auth/passkeys/**).
  'PASSKEY_REGISTER_START',
  'GOOGLE_LINK_START',
  'GOOGLE_LINK_UNSUPPORTED',
  'GOOGLE_LINK_ERROR',
  'LOGIN_SUCCESS',
  'LOGIN_BLOCKED',
  'LOGIN_NO_ACCESS',
  'LOGOUT',
  'PERFORMANCE_METRIC',
]);

export async function POST(req: Request) {
  try {
    const g = await guardPublicJsonPost(req, {
      keyPrefix: 'security_log',
      windowMs: 60_000,
      max: 60,
      honeypot: false,
    });
    if (!g.ok) return g.response;
    const body = g.body;
    const event = String(body?.event || '');
    if (!ALLOWED_EVENTS.has(event)) return NextResponse.json({ error: 'Invalid event' }, { status: 400 });

    const detailsRaw = body?.details;
    const details = detailsRaw && typeof detailsRaw === 'object' && !Array.isArray(detailsRaw) ? detailsRaw : {};
    if (JSON.stringify(details).length > 4000) return NextResponse.json({ error: 'Details too large' }, { status: 400 });

    const isMetric = event === 'PERFORMANCE_METRIC';
    let user: { id: string; email?: string | null } | null = null;
    if (!isMetric) {
      user = await requireUser(req);
    } else {
      // Metriky posílá WebVitalsReporter i pro anonymní návštěvníky (bez tokenu).
      const token = getBearerToken(req);
      if (token) {
        try {
          const r = await getServerSupabase().auth.getUser(token);
          user = r.data?.user || null;
        } catch {
          user = null;
        }
      }
    }

    // user_security_logs.user_id je NOT NULL → anonymní metriku nelze uložit, jen ji potvrdíme.
    if (!user?.id) return NextResponse.json({ ok: true, skipped: true });

    const ins = await getServerSupabase()
      .from('user_security_logs')
      .insert([{ user_id: user.id, user_email: user.email || null, event, details }])
      .select('id')
      .single();
    if (ins.error) {
      // Logování metrik je best-effort, nesmí shazovat klienta.
      if (isMetric) return NextResponse.json({ ok: false, skipped: true });
      throw ins.error;
    }

    return NextResponse.json({ ok: true, id: ins.data?.id || null });
  } catch (e: any) {
    const msg = e?.message;
    const status = msg === 'Unauthorized' ? 401 : msg === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: msg || 'Error' }, { status });
  }
}
