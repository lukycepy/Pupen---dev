import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { rateLimit } from '@/lib/rate-limit';
import { isSameSiteRequest } from '@/lib/request-origin';
import { isSandboxEnv } from '@/lib/env/sandbox';
import { envWhitelistIps, getAccessClientIp, ipMatchesList, parseIpList } from '@/lib/security/ip-whitelist';
import { createNotifications } from '@/lib/notifications/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;
const HOUR = 3_600_000;

const reply = (code: string, status = 200) => NextResponse.json({ code }, { status, headers: { 'Cache-Control': 'no-store' } });

const clean = (v: unknown) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

async function superadminIds() {
  const sb = getServerSupabase();
  const ids = new Set<string>();
  const direct = await sb.from('profiles').select('id').eq('can_manage_admins', true).limit(100);
  for (const r of (direct.data || []) as Array<{ id: string }>) ids.add(r.id);
  const roles = await sb.from('app_roles').select('id, permissions').limit(500);
  const roleIds = ((roles.data || []) as Array<{ id: string; permissions: Record<string, unknown> | null }>)
    .filter((r) => r.permissions?.can_manage_admins === true)
    .map((r) => r.id);
  if (roleIds.length) {
    const assigned = await sb.from('app_user_roles').select('user_id').in('role_id', roleIds).limit(200);
    for (const r of (assigned.data || []) as Array<{ user_id: string }>) ids.add(r.user_id);
  }
  return [...ids];
}

/** Veřejná žádost o povolení IP z blokovací stránky. IP se bere výhradně z hlaviček, nikdy z těla. */
export async function POST(req: Request) {
  try {
    const host = String(req.headers.get('host') || '').replace(/:\d+$/, '');
    if (!isSandboxEnv(host)) return reply('NOT_FOUND', 404);
    if (!isSameSiteRequest(req)) return reply('FORBIDDEN', 403);

    const ip = getAccessClientIp(req.headers);
    if (!ip) return reply('NO_IP', 400);

    const raw = await req.text();
    if (raw.length > 4000) return reply('INVALID', 400);
    let body: Record<string, unknown> = {};
    try {
      body = (JSON.parse(raw) || {}) as Record<string, unknown>;
    } catch {
      return reply('INVALID', 400);
    }
    // Honeypot: botovi se tváříme, že je hotovo.
    if (clean(body.website)) return reply('CREATED');

    const name = clean(body.name);
    const email = clean(body.email).toLowerCase();
    const reason = clean(body.reason);
    if (name.length < 2 || name.length > 100) return reply('INVALID_NAME', 400);
    if (email && (email.length > 200 || !EMAIL.test(email))) return reply('INVALID_EMAIL', 400);
    if (reason.length > 300) return reply('INVALID_REASON', 400);

    // Limit na IP + celkový strop (IP z hlaviček lze při přímém přístupu střídat).
    const perIp = await rateLimit({ bucket: 'ip-wl-request', key: ip, windowMs: HOUR, max: 3 });
    if (!perIp.ok) return reply('RATE_LIMITED', 429);
    const total = await rateLimit({ bucket: 'ip-wl-request-all', key: 'all', windowMs: HOUR, max: 30 });
    if (!total.ok) return reply('RATE_LIMITED', 429);

    const sb = getServerSupabase();
    const settings = await sb.from('site_settings').select('sandbox_allowed_ips').eq('id', 1).maybeSingle();
    if (settings.error) throw settings.error;
    const allowed = [...parseIpList((settings.data as { sandbox_allowed_ips?: string[] } | null)?.sandbox_allowed_ips || []), ...envWhitelistIps()];
    if (ipMatchesList(ip, allowed)) return reply('ALREADY_ALLOWED');

    const ins = await sb
      .from('ip_whitelist_requests')
      .insert([{ ip_address: ip, requester_name: name, requester_email: email || null, reason: reason || null }])
      .select('id')
      .single();
    // 23505 = unikátní index: pro tuto IP už jedna žádost čeká.
    if (ins.error?.code === '23505') return reply('PENDING');
    if (ins.error) throw ins.error;

    const id = String((ins.data as { id: string }).id);
    const ids = await superadminIds().catch(() => [] as string[]);
    await createNotifications(
      ids.map((userId) => ({
        userId,
        type: 'system' as const,
        title: 'Nová žádost o povolení IP',
        body: `${name} žádá o přístup na sandbox z IP ${ip}.`,
        linkUrl: '/cs/admin/dashboard#platform',
        dedupeKey: `ip_wl_request:${id}:${userId}`,
      })),
    );
    return reply('CREATED');
  } catch {
    return reply('ERROR', 500);
  }
}
