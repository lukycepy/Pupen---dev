import { getModuleVisibility } from '@/lib/site/modules-server';
import { getAppleWalletStatus, getGoogleWalletStatus } from './config';

/**
 * Tlačítka „Přidat do Apple/Google Wallet“ se zobrazí jen se zapnutým modulem `wallet`
 * (module_settings, výchozí hidden) A nakonfigurovanými certifikáty/klíči v .env.
 */
export async function getWalletAvailability() {
  const visible = (await getModuleVisibility('wallet').catch(() => 'hidden')) !== 'hidden';
  return {
    moduleEnabled: visible,
    apple: visible && getAppleWalletStatus().configured,
    google: visible && getGoogleWalletStatus().configured,
  };
}
