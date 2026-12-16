import { getServerSupabase } from '@/lib/supabase-server';

/** Dočasné podrobné logování zapnuté z adminu (DEV-040). Do logu jde jen metoda, cesta a modul. */
let cache: { at: number; until: number } = { at: 0, until: 0 };

export async function debugLog(req: Request, moduleKey: string): Promise<void> {
  try {
    if (Date.now() - cache.at > 30_000) {
      cache = { at: Date.now(), until: cache.until };
      const { data } = await getServerSupabase().from('site_settings').select('value').eq('key', 'analytics.config').maybeSingle();
      cache.until = Date.parse((data?.value as { debug_until?: string } | null)?.debug_until ?? '') || 0;
    }
    if (cache.until > Date.now()) console.info(`[debug] ${req.method} ${new URL(req.url).pathname} modul=${moduleKey}`);
  } catch {
    // Logování nesmí shodit požadavek.
  }
}
