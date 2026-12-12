import { getModuleVisibility } from '@/lib/site/modules-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { getAppleWalletStatus, getGoogleWalletStatus } from './config';

/** Komu se Wallet nabízí: ověřený člen (`member`), nebo držitel vstupenky podle e-mailu. */
export type WalletViewer = { member?: boolean; email?: string | null };

async function isMember(viewer: WalletViewer) {
  if (viewer.member) return true;
  const email = String(viewer.email || '').trim().replace(/[\\%_]/g, '\\$&');
  if (!email) return false;
  const res = await getServerSupabase().from('profiles').select('id').ilike('email', email).eq('is_member', true).limit(1);
  return !res.error && !!res.data?.length;
}

/**
 * Tlačítka „Přidat do Apple/Google Wallet“ se zobrazí jen se zapnutým modulem `wallet`
 * (module_settings, výchozí hidden; `members_only` = jen pro členy) A nakonfigurovanými
 * certifikáty/klíči v .env.
 */
export async function getWalletAvailability(viewer: WalletViewer = {}) {
  const visibility = await getModuleVisibility('wallet').catch(() => 'hidden' as const);
  const visible = visibility === 'public' || (visibility === 'members_only' && (await isMember(viewer).catch(() => false)));
  return {
    moduleEnabled: visible,
    apple: visible && getAppleWalletStatus().configured,
    google: visible && getGoogleWalletStatus().configured,
  };
}
