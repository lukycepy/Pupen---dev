import { NextResponse } from 'next/server';
import { jsonError, NO_STORE_HEADERS } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { loadPublicSiteSettings } from '@/lib/site-settings-server';
import { USERNAME_RE } from '@/lib/site-settings';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Je uživatelské jméno volné? Jen pro registraci se zapnutou metodou `username_password`. */
export async function GET(req: Request) {
  const settings = await loadPublicSiteSettings();
  if (!settings.auth_methods.username_password) return jsonError('method_disabled', 403);

  const username = (new URL(req.url).searchParams.get('u') || '').trim().toLowerCase();
  if (!USERNAME_RE.test(username)) return jsonError('invalid_input', 400);

  const limit = rateLimit(`username-available:${getClientIp(req.headers) || 'unknown'}`, 60, 60_000);
  if (!limit.ok) return jsonError('rate_limited', 429);

  try {
    const { count, error } = await getServerSupabase()
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .ilike('username', username.replace(/[\\%_]/g, (c) => `\\${c}`));
    if (error) throw error;
    return NextResponse.json({ available: (count ?? 0) === 0 }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[username-available]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
