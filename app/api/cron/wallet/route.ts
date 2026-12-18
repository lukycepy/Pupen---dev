import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS } from '@/lib/auth';
import { notify } from '@/lib/admin-tools-server';
import { appleCertHealth, applePassType, pushApplePass } from '@/lib/apple-wallet';
import { acquireCronLock, cronAuthorized, recordCronRun } from '@/lib/cron';
import { loadMemberCard, memberSerial } from '@/lib/member-card';
import { getServerSupabase } from '@/lib/supabase-server';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { loadWalletConfig } from '@/lib/wallet-config-server';
import { updateGoogleMemberObject } from '@/lib/wallet';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Cron (Bearer CRON_SECRET, doporučeno každých 5 minut): změny členských kartiček (příspěvek, funkce, stav člena)
 * přepíše v Google Wallet (PATCH) a pošle tichý push zařízením s Apple Wallet. Fronta je tabulka wallet_passes.
 */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const db = getServerSupabase();
  const cfg = await loadWalletConfig();
  const stats = { processed: 0, google: 0, apple: 0, failed: 0 };
  try {
    const { data: dirty, error } = await db.from('wallet_passes').select('user_id').eq('dirty', true).limit(50);
    if (error) throw error;
    for (const row of dirty ?? []) {
      const uid = row.user_id as string;
      try {
        const card = await loadMemberCard(uid);
        if (card) {
          const g = await updateGoogleMemberObject(card, cfg, getPublicBaseUrl());
          if (g === 'ok') stats.google++;
          if (g === 'error') throw new Error('google');
          if (applePassType()) {
            const { data: devices } = await db.from('wallet_devices').select('device_id, push_token').eq('serial', memberSerial(uid));
            for (const d of devices ?? []) {
              const r = await pushApplePass(d.push_token as string);
              if (r === 'ok') stats.apple++;
              else if (r === 'gone') await db.from('wallet_devices').delete().match({ device_id: d.device_id, serial: memberSerial(uid) });
            }
          }
        }
        await db.from('wallet_passes').update({ dirty: false }).eq('user_id', uid);
        stats.processed++;
      } catch (e) {
        stats.failed++;
        console.error('[cron/wallet]', e instanceof Error ? e.message : e);
      }
    }
    // Certifikát Apple Wallet: upozornění správcům 30 dní předem (jednou denně, při vypršení pokaždé).
    const cert = await appleCertHealth();
    if ((cert.state === 'soon' || cert.state === 'expired') && new Date().getUTCHours() === 6) {
      const { data: admins } = await db.from('profiles').select('id').eq('role', 'superadmin').eq('is_active', true);
      await notify((admins ?? []).map((a) => a.id as string), `Certifikát Apple Wallet ${cert.state === 'expired' ? 'vypršel' : `vyprší za ${cert.daysLeft} dní`} (${cert.expires})`, '/cs/admin?tab=integrations').catch(() => {});
    }
    await recordCronRun('wallet', stats.failed === 0, stats);
    return NextResponse.json({ ok: true, ...stats }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/wallet]', error instanceof Error ? error.message : error);
    await recordCronRun('wallet', false, { error: 'failed' });
    return NextResponse.json({ error: 'failed' }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
