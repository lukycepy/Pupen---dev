import { getServerSupabase } from '@/lib/supabase-server';
import { buildDefaultPagesConfig } from '@/lib/site/pages-registry';
import { getModuleVisibilityMap } from '@/lib/site/modules-server';
import { applyModuleFlagsToPages } from '@/lib/site/modules';
import { isSandboxEnv } from '@/lib/env/sandbox';

export interface PublicSiteConfigRow {
  maintenance_enabled?: boolean | null;
  maintenance_start_at?: string | null;
  maintenance_end_at?: string | null;
  pages?: Record<string, any> | null;
  home?: Record<string, any> | null;
}

const TTL_MS = 15_000;
let cache: { value: PublicSiteConfigRow; atMs: number } | null = null;
let inFlight: Promise<PublicSiteConfigRow> | null = null;

/**
 * Serverové načtení veřejné konfigurace webu (krátká in-memory cache), aby šlo
 * navbar a úvodní stránku vyrenderovat už při SSR bez dodatečného fetch na klientu.
 * Při chybě (např. chybějící env v CI) vrací prázdný objekt → použijí se výchozí hodnoty.
 */
export async function getPublicSiteConfigRow(): Promise<PublicSiteConfigRow> {
  if (cache && Date.now() - cache.atMs < TTL_MS) return cache.value;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const supabase = getServerSupabase();
      const configId = Number(process.env.SITE_CONFIG_ID || 1) || 1;
      const { data, error } = await supabase
        .from('site_public_config')
        .select('maintenance_enabled, maintenance_start_at, maintenance_end_at, pages, home')
        .eq('id', configId)
        .maybeSingle<PublicSiteConfigRow>();
      if (error) throw error;
      const value = data || {};
      cache = { value, atMs: Date.now() };
      return value;
    } catch {
      return cache?.value || {};
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Stejné sloučení jako /api/site-config: výchozí nastavení stránek + uložená konfigurace. */
export async function getPublicSitePages(): Promise<Record<string, any>> {
  const row = await getPublicSiteConfigRow();
  const stored = row.pages && typeof row.pages === 'object' ? row.pages : {};
  const [modules] = await Promise.all([getModuleVisibilityMap()]);
  return applyModuleFlagsToPages({ ...buildDefaultPagesConfig(), ...stored }, modules, isSandboxEnv());
}
