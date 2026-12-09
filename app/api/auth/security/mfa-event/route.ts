import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { guardPublicJsonPost } from '@/lib/public-post-guard';
import { recordSecurityEvent } from '@/lib/security/security-events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type MfaEvent = 'MFA_ENABLED' | 'MFA_DISABLED';

/**
 * Klient ohlásí zapnutí/vypnutí TOTP (samotnou změnu dělá supabase-js přímo proti GoTrue).
 * Server klientovi nevěří: skutečný stav faktorů ověří přes admin API a teprve pak
 * zapíše událost do `user_security_logs` a zařadí bezpečnostní e-mail.
 */
export async function POST(req: Request) {
  try {
    const g = await guardPublicJsonPost(req, { keyPrefix: 'security_mfa_event', windowMs: 60_000, max: 20, honeypot: false });
    if (!g.ok) return g.response;

    const user = await requireUser(req);
    const event = String(g.body?.event || '') as MfaEvent;
    if (event !== 'MFA_ENABLED' && event !== 'MFA_DISABLED') return NextResponse.json({ error: 'Invalid event' }, { status: 400 });
    const lang = g.body?.lang === 'en' ? 'en' : 'cs';

    const supabase = getServerSupabase();
    const factorsRes = await supabase.auth.admin.mfa.listFactors({ userId: user.id });
    if (factorsRes.error) throw factorsRes.error;
    const verifiedTotp = (factorsRes.data?.factors || []).filter((f) => f.factor_type === 'totp' && f.status === 'verified');
    const hasTotp = verifiedTotp.length > 0;

    // Stav musí odpovídat ohlášené události, jinak nejde o skutečnou změnu.
    if ((event === 'MFA_ENABLED') !== hasTotp) return NextResponse.json({ error: 'State mismatch' }, { status: 409 });

    // Deduplikace: pokud je poslední zaznamenaná MFA událost stejná, stav se od té doby nezměnil.
    const last = await supabase
      .from('user_security_logs')
      .select('event')
      .eq('user_id', user.id)
      .in('event', ['MFA_ENABLED', 'MFA_DISABLED'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ event: string }>();
    if (!last.error && last.data?.event === event) return NextResponse.json({ ok: true, skipped: true });

    const result = await recordSecurityEvent({
      userId: user.id,
      email: user.email || null,
      event,
      req,
      lang,
      details: { totp_factors: verifiedTotp.length },
    });
    return NextResponse.json({ ok: true, queued: result.queued }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Error';
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: status === 500 ? 'Error' : message }, { status });
  }
}
