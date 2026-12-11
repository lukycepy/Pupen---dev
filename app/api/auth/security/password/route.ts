import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { guardPublicJsonPost } from '@/lib/public-post-guard';
import { rateLimit } from '@/lib/rate-limit';
import { evaluatePassword } from '@/lib/auth/password-policy';
import { isPasswordCompromised } from '@/lib/security/pwned-passwords';
import { recordSecurityEvent } from '@/lib/security/security-events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Změna hesla přihlášeného uživatele (členský portál i session z recovery odkazu Supabase).
 * Běží na serveru, aby šlo spolehlivě zapsat bezpečnostní událost a zařadit notifikaci.
 * Záměrně se neblokuje v Read-Only režimu: změna hesla je při bezpečnostním incidentu žádoucí.
 */
export async function POST(req: Request) {
  try {
    const g = await guardPublicJsonPost(req, { keyPrefix: 'security_password_ip', windowMs: 10 * 60_000, max: 30, honeypot: false });
    if (!g.ok) return g.response;

    const user = await requireUser(req);
    const rl = await rateLimit({ bucket: 'security_password_user', key: user.id, windowMs: 10 * 60_000, max: 5 });
    if (!rl.ok) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.retryAfterMs / 1000)) } });
    }

    const password = typeof g.body?.password === 'string' ? g.body.password : '';
    const lang = g.body?.lang === 'en' ? 'en' : 'cs';
    const source = g.body?.source === 'recovery' ? 'recovery' : 'settings';
    if (!password) return NextResponse.json({ error: 'Invalid password' }, { status: 400 });
    const pw = evaluatePassword(password, { email: user.email || '' });
    if (!pw.ok) return NextResponse.json({ error: 'Password does not meet policy' }, { status: 400 });

    if (await isPasswordCompromised(password)) return NextResponse.json({ error: 'PASSWORD_COMPROMISED' }, { status: 400 });

    const upd = await getServerSupabase().auth.admin.updateUserById(user.id, { password });
    if (upd.error) throw upd.error;

    await recordSecurityEvent({
      userId: user.id,
      email: user.email || null,
      event: 'PASSWORD_CHANGED',
      req,
      lang,
      details: { source },
    });

    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Error';
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500;
    return NextResponse.json({ error: status === 500 ? 'Error' : message }, { status });
  }
}
