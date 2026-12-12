import { NextResponse } from 'next/server';
import { requireSuperadmin } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, routeError } from '@/lib/http/route-error';
import { isSandboxEnv } from '@/lib/env/sandbox';
import { envWhitelistEnabled, envWhitelistIps, getAccessClientIp, ipMatchesList, isLoopbackIp, normalizeIpSchedule, parseIpList, validateIpSchedule, type IpSchedule } from '@/lib/security/ip-whitelist';
import { AI_MODULE_IDS, SITE_MODULES, normalizeVisibility } from '@/lib/site/modules';
import { clearModuleCache, getModuleVisibilityMap, isAiKillSwitchEnv } from '@/lib/site/modules-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function loadWhitelist() {
  const res = await getServerSupabase().from('site_settings').select('*').eq('id', 1).maybeSingle();
  if (res.error) throw res.error;
  const row = (res.data || {}) as { sandbox_ip_whitelist_enabled?: boolean; sandbox_allowed_ips?: string[]; sandbox_ip_schedule?: unknown; updated_at?: string; updated_by?: string };
  return { enabled: !!row.sandbox_ip_whitelist_enabled, ips: parseIpList(row.sandbox_allowed_ips || []), schedule: normalizeIpSchedule(row.sandbox_ip_schedule), updated_at: row.updated_at || null, updated_by: row.updated_by || null };
}

/** GET – aktuální IP admina, stav whitelistu (DB + env) a matice viditelnosti modulů. Jen superadmin. */
export async function GET(req: Request) {
  try {
    await requireSuperadmin(req);
    const [whitelist, modules] = await Promise.all([loadWhitelist(), getModuleVisibilityMap()]);
    return NextResponse.json({
      ok: true,
      currentIp: getAccessClientIp(req.headers),
      sandbox: isSandboxEnv(new URL(req.url).hostname),
      whitelist: { ...whitelist, envEnabled: envWhitelistEnabled(), envIps: envWhitelistIps() },
      modules: SITE_MODULES.map((m) => ({ id: m.id, label: m.label, visibility: modules[m.id] })),
      aiKillSwitch: { env: isAiKillSwitchEnv(), active: AI_MODULE_IDS.every((id) => modules[id] === 'hidden') },
    });
  } catch (e) {
    return routeError(e);
  }
}

/** PUT { whitelist?: { enabled, ips, schedule? }, modules?: Record<id, visibility>, aiKillSwitch?: true } */
export async function PUT(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireSuperadmin(req);
    const body = (await req.json().catch(() => ({}))) as { whitelist?: { enabled?: unknown; ips?: unknown; schedule?: unknown }; modules?: Record<string, unknown>; aiKillSwitch?: unknown };
    const sb = getServerSupabase();
    const now = new Date().toISOString();

    if (body.whitelist) {
      const enabled = body.whitelist.enabled === true;
      const ips = parseIpList(body.whitelist.ips);
      const myIp = getAccessClientIp(req.headers);
      // Pojistka: whitelist nelze zapnout (ani ponechat zapnutý), pokud v něm není IP přihlášeného admina.
      if (enabled && !isLoopbackIp(myIp) && !ipMatchesList(myIp, [...ips, ...envWhitelistIps()])) return badRequest('OWN_IP_NOT_LISTED');
      if (enabled && !ips.length) return badRequest('EMPTY_LIST');
      let schedule: IpSchedule | null = null;
      if (body.whitelist.schedule !== undefined) {
        const parsed = validateIpSchedule(body.whitelist.schedule);
        if (!parsed.ok) return badRequest(parsed.code);
        schedule = parsed.schedule;
      }
      const res = await sb
        .from('site_settings')
        .upsert([{ id: 1, sandbox_ip_whitelist_enabled: enabled, sandbox_allowed_ips: ips, ...(schedule ? { sandbox_ip_schedule: schedule } : {}), updated_at: now, updated_by: user.email || null }], { onConflict: 'id' });
      if (res.error) throw res.error;
      (globalThis as any).__PUPEN_IP_WL_CACHE__ = null;
      await writeAdminAudit({ adminEmail: user.email, action: 'SANDBOX_IP_WHITELIST_UPDATE', targetId: 'site_settings', details: { enabled, count: ips.length, schedule } });
    }

    if (body.modules && typeof body.modules === 'object') {
      const rows = Object.entries(body.modules)
        .map(([id, v]) => ({ id, v: normalizeVisibility(v) }))
        .filter((r) => r.v && SITE_MODULES.some((m) => m.id === r.id))
        .map((r) => ({ module_id: r.id, visibility: r.v as string, updated_at: now, updated_by: user.email || null }));
      if (rows.length) {
        const res = await sb.from('module_settings').upsert(rows, { onConflict: 'module_id' });
        if (res.error) throw res.error;
        clearModuleCache();
        await writeAdminAudit({ adminEmail: user.email, action: 'MODULE_VISIBILITY_UPDATE', targetId: 'module_settings', details: Object.fromEntries(rows.map((r) => [r.module_id, r.visibility])) });
      }
    }

    // AI-053: kill switch – jedním krokem skryje všechny AI moduly (PI chat, AI asistent). Zapnutí zpět jde přes matici modulů.
    if (body.aiKillSwitch === true) {
      const rows = AI_MODULE_IDS.map((id) => ({ module_id: id, visibility: 'hidden', updated_at: now, updated_by: user.email || null }));
      const res = await sb.from('module_settings').upsert(rows, { onConflict: 'module_id' });
      if (res.error) throw res.error;
      clearModuleCache();
      await writeAdminAudit({ adminEmail: user.email, action: 'AI_KILL_SWITCH', targetId: 'module_settings', details: { modules: [...AI_MODULE_IDS] } });
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    return routeError(e);
  }
}
