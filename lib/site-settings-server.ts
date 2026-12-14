import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { getServerSupabase } from '@/lib/supabase-server';
import {
  PUBLIC_SITE_KEYS,
  SITE_KEYS,
  parseAdminSettings,
  parsePublicSettings,
  type AdminSiteSettings,
  type PublicSiteSettings,
} from '@/lib/site-settings';

/** Veřejná nastavení přes anon klíč (RLS: jen is_public). Při chybě vrací výchozí hodnoty, nikdy nepadá. */
export async function loadPublicSiteSettings(): Promise<PublicSiteSettings> {
  if (!isSupabaseConfigured()) return parsePublicSettings([]);
  try {
    const { data, error } = await getSupabase()
      .from('site_settings')
      .select('key, value')
      .in('key', [...PUBLIC_SITE_KEYS])
      .abortSignal(AbortSignal.timeout(3000));
    if (error) throw error;
    return parsePublicSettings(data ?? []);
  } catch (error) {
    console.error('[site-settings] Načtení veřejných nastavení selhalo:', error instanceof Error ? error.message : error);
    return parsePublicSettings([]);
  }
}

/** Všechna nastavení Modulu 1 přes service role. Volat jen po guardu (requireModulePermission). */
export async function loadAdminSiteSettings(): Promise<AdminSiteSettings> {
  const { data, error } = await getServerSupabase()
    .from('site_settings')
    .select('key, value')
    .in('key', Object.values(SITE_KEYS));
  if (error) throw error;
  return parseAdminSettings(data ?? []);
}
