import { parseBlockPage, type BlockPageSettings } from '@/lib/block-page';
import { SITE_KEYS } from '@/lib/site-settings';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Konfigurace stránky blokace serverovým klientem (service role), nezávisle na RLS pro anon.
 * Jen pro server (proxy a /api/public/ip-request). Výsledek obsahuje e-mailové adresy:
 * nikdy ho neposílat klientovi, ven jde jen HTML z renderBlockPage(), které adresy nevkládá.
 */
export async function loadBlockPageConfig(): Promise<BlockPageSettings> {
  const { data, error } = await getServerSupabase()
    .from('site_settings')
    .select('value')
    .eq('key', SITE_KEYS.sandboxBlockPage)
    .abortSignal(AbortSignal.timeout(2000))
    .maybeSingle();
  if (error) throw new Error(error.message);
  return parseBlockPage(data?.value);
}
