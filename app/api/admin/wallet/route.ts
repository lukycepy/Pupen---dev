import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { appleWalletEnabled } from '@/lib/apple-wallet';
import { getServerSupabase } from '@/lib/supabase-server';
import { googleWalletEnabled, patchGoogleMemberClass } from '@/lib/wallet';
import { WALLET_CONFIG_KEY, normalizeWalletConfig } from '@/lib/wallet-config';
import { loadWalletConfig } from '@/lib/wallet-config-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.discriminatedUnion('action', [z.object({ action: z.literal('save'), config: z.unknown() }).strict(), z.object({ action: z.literal('sync') }).strict()]);

/** Označí všechny aktivní členské karty k přepsání (Google PATCH objektu a push Apple řeší cron wallet). */
async function markAllDirty(): Promise<number> {
  const db = getServerSupabase();
  const { data } = await db.from('profiles').select('id').eq('is_member', true).eq('is_active', true).limit(5000);
  const now = new Date().toISOString();
  const rows = (data ?? []).map((p) => ({ user_id: p.id as string, dirty: true, updated_at: now }));
  for (let i = 0; i < rows.length; i += 500) await db.from('wallet_passes').upsert(rows.slice(i, i + 500), { onConflict: 'user_id' });
  return rows.length;
}

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'integrations', 'view');
    const db = getServerSupabase();
    const [config, devices, queued] = await Promise.all([
      loadWalletConfig(),
      db.from('wallet_devices').select('device_id', { count: 'exact', head: true }),
      db.from('wallet_passes').select('user_id', { count: 'exact', head: true }).eq('dirty', true),
    ]);
    return NextResponse.json({ config, google: googleWalletEnabled(), apple: appleWalletEnabled(), apple_devices: devices.count ?? 0, queued: queued.count ?? 0 }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/wallet');
  }
}

/** `save` uloží šablonu, `sync` ji propíše: PATCH GenericClass v Google Wallet a fronta pro všechny karty (Apple push řeší cron wallet). */
export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'integrations', 'edit');
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const db = getServerSupabase();
    const old = await loadWalletConfig();
    let config = old;
    if (parsed.data.action === 'save') {
      config = normalizeWalletConfig(parsed.data.config);
      const { error } = await db.from('site_settings').upsert({ key: WALLET_CONFIG_KEY, value: config, is_public: false, updated_by: ctx.user.id, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) throw error;
      await logAdminAction(ctx, { action: 'wallet.template_saved', targetType: 'site_setting', targetId: WALLET_CONFIG_KEY, oldValue: old, newValue: config });
    }
    const google = await patchGoogleMemberClass(config);
    const cards = await markAllDirty();
    await logAdminAction(ctx, { action: 'wallet.sync', targetType: 'site_setting', targetId: WALLET_CONFIG_KEY, details: { google, cards, trigger: parsed.data.action } });
    return NextResponse.json({ ok: true, config, google, cards }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/wallet');
  }
}
