import { timingSafeEqual } from 'node:crypto';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Společné pomocníky cron endpointů (`Authorization: Bearer $CRON_SECRET`).
 * Bez nastaveného CRON_SECRET je každý cron endpoint zavřený (401).
 */
export function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const token = (req.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || '';
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Poslední běh automatizace (tabulka cron_runs, migrace 012). Chyba zápisu běh neshodí. */
export async function recordCronRun(job: string, ok: boolean, result: Record<string, unknown>): Promise<void> {
  try {
    const { error } = await getServerSupabase().from('cron_runs').upsert({ job, ok, result, last_run_at: new Date().toISOString() }, { onConflict: 'job' });
    if (error) throw error;
  } catch (error) {
    console.error(`[cron/${job}] Zápis do cron_runs selhal:`, error instanceof Error ? error.message : error);
  }
}

/** Odeslání po malých dávkách s pauzou (šetří Mailcow a jeho IP reputaci). */
export async function inBatches<T>(items: T[], size: number, pauseMs: number, fn: (item: T) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
    if (i + size < items.length) await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
}
