import { getServerSupabase } from '@/lib/supabase-server';
import { WALLET_CONFIG_KEY, normalizeWalletConfig, type WalletConfig } from '@/lib/wallet-config';

/** Šablona karty ze `site_settings` (neveřejný klíč). Chyba čtení = výchozí šablona. */
export async function loadWalletConfig(): Promise<WalletConfig> {
  try {
    const { data } = await getServerSupabase().from('site_settings').select('value').eq('key', WALLET_CONFIG_KEY).maybeSingle();
    return normalizeWalletConfig(data?.value);
  } catch {
    return normalizeWalletConfig(null);
  }
}
