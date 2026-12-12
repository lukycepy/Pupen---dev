import { NextResponse } from 'next/server';
import { notFound } from 'next/navigation';
import { getServerSupabase } from '@/lib/supabase-server';
import { requireMember } from '@/lib/server-auth';
import { AI_MODULE_IDS, defaultModuleMap, normalizeVisibility, visibilityOf, type ModuleVisibility } from '@/lib/site/modules';

type Cache = { map: Record<string, ModuleVisibility>; atMs: number };
const TTL_MS = 15_000;
const g = globalThis as unknown as { __PUPEN_MODULES_CACHE__?: Cache | null };

/** Tvrdý kill switch AI z prostředí (AI_KILL_SWITCH=1) – přebije nastavení v DB. */
export function isAiKillSwitchEnv() {
  return /^(1|true|on|yes)$/i.test(String(process.env.AI_KILL_SWITCH || '').trim());
}

export function clearModuleCache() {
  g.__PUPEN_MODULES_CACHE__ = null;
}

/** Mapa viditelnosti modulů (DB `module_settings`, fallback z registru). */
export async function getModuleVisibilityMap(): Promise<Record<string, ModuleVisibility>> {
  const now = Date.now();
  const c = g.__PUPEN_MODULES_CACHE__;
  if (c && now - c.atMs < TTL_MS) return c.map;
  const map = defaultModuleMap();
  try {
    const res = await getServerSupabase().from('module_settings').select('module_id, visibility');
    if (!res.error) {
      for (const r of (res.data || []) as Array<{ module_id: string; visibility: string }>) {
        const v = normalizeVisibility(r.visibility);
        if (v) map[r.module_id] = v;
      }
    }
  } catch {}
  if (isAiKillSwitchEnv()) for (const id of AI_MODULE_IDS) map[id] = 'hidden';
  g.__PUPEN_MODULES_CACHE__ = { map, atMs: now };
  return map;
}

export async function getModuleVisibility(id: string): Promise<ModuleVisibility> {
  return visibilityOf(await getModuleVisibilityMap(), id);
}

/**
 * Guard pro API: hidden → 404, members_only → vyžaduje přihlášeného člena (401/403).
 * Vrací Response k okamžitému vrácení, nebo null (přístup povolen).
 */
export async function moduleApiGuard(req: Request, id: string): Promise<Response | null> {
  const v = await getModuleVisibility(id);
  if (v === 'hidden') return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  if (v === 'members_only') {
    try {
      await requireMember(req);
    } catch (e) {
      const status = e instanceof Error && e.message === 'Forbidden' ? 403 : 401;
      return NextResponse.json({ error: status === 403 ? 'Forbidden' : 'Unauthorized' }, { status });
    }
  }
  return null;
}

/** Pro serverové layouty stránek: hidden → 404, jinak vrátí viditelnost (members_only řeší ModuleGate). */
export async function enforcePageModule(id: string): Promise<ModuleVisibility> {
  const v = await getModuleVisibility(id);
  if (v === 'hidden') notFound();
  return v;
}
