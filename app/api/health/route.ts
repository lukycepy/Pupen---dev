import { statfs } from 'node:fs/promises';
import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0' };
const DB_TIMEOUT_MS = 3000;

/**
 * Lehký healthcheck: běh serveru + minimální dotaz do DB (HEAD na veřejně čitelnou `site_settings`).
 * Kontrakt: 200 `ok`, 200 `degraded` (chybí env), 503 `error` (DB nedostupná). Nevrací žádné interní údaje.
 */
export async function GET() {
  const timestamp = new Date().toISOString();
  const hasSupabaseEnv = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!hasSupabaseEnv) {
    return NextResponse.json({ status: 'degraded', db: 'not_configured', timestamp }, { headers: NO_STORE });
  }

  const start = Date.now();
  try {
    const { error } = await supabase
      .from('site_settings')
      .select('key', { head: true, count: 'planned' })
      .limit(1)
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
    if (error) throw error;
    // Auth (GoTrue) a volné místo na disku: problém = 'degraded' (web běží), nikdy 503; vrací se jen stavy a procenta.
    const auth = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, { headers: { apikey: String(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) }, signal: AbortSignal.timeout(DB_TIMEOUT_MS), cache: 'no-store' }).then((r) => (r.ok ? 'ok' : 'error')).catch(() => 'error');
    let diskFreePct: number | null = null;
    try {
      const fs = await statfs(process.cwd());
      diskFreePct = Math.round((fs.bavail / fs.blocks) * 100);
    } catch {
      diskFreePct = null;
    }
    const disk = diskFreePct === null ? 'unknown' : diskFreePct < 10 ? 'low' : 'ok';
    const status = auth === 'ok' && disk !== 'low' ? 'ok' : 'degraded';
    return NextResponse.json({ status, db: 'ok', auth, disk, diskFreePct, latencyMs: Date.now() - start, timestamp }, { headers: NO_STORE });
  } catch (error) {
    console.error('[health] Database connection failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ status: 'error', db: 'error', timestamp }, { status: 503, headers: NO_STORE });
  }
}
