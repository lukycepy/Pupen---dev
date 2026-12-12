import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { writeServerLog } from '@/lib/logs/server-logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0' };
const DB_TIMEOUT_MS = 3000;

/**
 * Lehký healthcheck: běh serveru + minimální dotaz do DB (ekvivalent `SELECT 1` přes PostgREST, bez načítání dat).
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
      .from('site_public_config')
      .select('id', { head: true, count: 'planned' })
      .limit(1)
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
    if (error) throw error;
    return NextResponse.json({ status: 'ok', db: 'ok', latencyMs: Date.now() - start, timestamp }, { headers: NO_STORE });
  } catch (error) {
    await writeServerLog({
      level: 'error',
      category: 'health',
      message: 'Database connection failed',
      data: { error: error instanceof Error ? error.message : String((error as { message?: unknown })?.message || error) },
    }).catch(() => {});
    return NextResponse.json({ status: 'error', db: 'error', timestamp }, { status: 503, headers: NO_STORE });
  }
}
