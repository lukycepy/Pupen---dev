import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, NO_STORE_HEADERS } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { recordFailedLogin } from '@/lib/security-events-server';
import { loadPublicSiteSettings } from '@/lib/site-settings-server';
import { USERNAME_RE } from '@/lib/site-settings';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({
  username: z.string().trim().toLowerCase().max(32),
  password: z.string().min(1).max(200),
});

/**
 * Přihlášení uživatelským jménem a heslem (MEM-033). Funguje jen se zapnutou metodou `username_password`.
 * Server přeloží username na e-mail (ten klientovi nikdy nevrací), ověří heslo přes Supabase Auth
 * a vrátí tokeny, které si klient uloží přes supabase.auth.setSession().
 * Chyby jsou záměrně jednotné (`invalid_credentials`), aby nešlo zjišťovat existenci účtů.
 */
export async function POST(req: Request) {
  const settings = await loadPublicSiteSettings();
  if (!settings.auth_methods.username_password) return jsonError('method_disabled', 403);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey || !process.env.SUPABASE_SERVICE_ROLE_KEY) return jsonError('not_configured', 503);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !USERNAME_RE.test(parsed.data.username)) return jsonError('invalid_credentials', 400);
  const { username, password } = parsed.data;

  const ip = getClientIp(req.headers) || 'unknown';
  const byIp = rateLimit(`username-login:ip:${ip}`, 20, 5 * 60_000);
  const byName = rateLimit(`username-login:user:${username}`, 10, 5 * 60_000);
  if (!byIp.ok || !byName.ok) {
    return NextResponse.json(
      { error: 'rate_limited' },
      { status: 429, headers: { ...NO_STORE_HEADERS, 'Retry-After': String(Math.max(byIp.retryAfterSec, byName.retryAfterSec)) } },
    );
  }

  try {
    // Service role je tu nutná (nepřihlášený uživatel nevidí cizí profily). Čte jen e-mail a stav účtu.
    const { data: profile, error } = await getServerSupabase()
      .from('profiles')
      .select('email, is_active')
      .ilike('username', username.replace(/[\\%_]/g, (c) => `\\${c}`))
      .maybeSingle();
    if (error) throw error;
    if (!profile?.email) return jsonError('invalid_credentials', 401);

    const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data, error: signInError } = await anon.auth.signInWithPassword({ email: profile.email, password });
    if (signInError || !data.session) {
      const code = (signInError as { code?: string } | null)?.code;
      if (code === 'email_not_confirmed') return jsonError('email_not_confirmed', 401);
      if (code === 'user_banned') return jsonError('inactive', 403);
      if (signInError?.status === 429) return jsonError('rate_limited', 429);
      await recordFailedLogin(username, ip);
      return jsonError('invalid_credentials', 401);
    }
    if (profile.is_active === false) {
      await anon.auth.signOut().catch(() => undefined);
      return jsonError('inactive', 403);
    }

    return NextResponse.json(
      { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error('[username-login]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
