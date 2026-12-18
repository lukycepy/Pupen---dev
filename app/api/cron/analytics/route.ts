import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { todayPrague } from '@/lib/calendar';
import { acquireCronLock, cronAuthorized, recordCronRun } from '@/lib/cron';
import { sendMail } from '@/lib/mailer';
import { getDictionary } from '@/lib/get-dictionary';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Denně: maže stará data měření a jednou za půl roku připomene revizi funkcí (DEV-050). */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const result = { reminded: false };
  try {
    const db = getServerSupabase();
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    for (const r of await Promise.all([
      db.from('web_stats').delete().lt('day', ago(800).slice(0, 10)),
      db.from('web_feedback').delete().lt('created_at', ago(365)),
      db.from('app_errors').delete().lt('last_seen', ago(90)),
      db.from('push_messages').delete().lt('created_at', ago(30)),
    ])) if (r.error) throw r.error;

    const today = todayPrague();
    const half = `${today.slice(0, 4)}-${Number(today.slice(5, 7)) <= 6 ? 1 : 2}`;
    const last = await db.from('site_settings').select('value').eq('key', 'analytics.review_sent').maybeSingle();
    if (['01', '07'].includes(today.slice(5, 7)) && last.data?.value !== half) {
      const t = (await getDictionary('cs')).analyticsPage.pdf;
      const admins = await db.from('profiles').select('email').in('role', ['admin', 'superadmin']).eq('is_active', true).not('email', 'is', null).limit(20);
      for (const a of admins.data ?? []) await sendMail({ to: [a.email as string], subject: t.reviewSubject, text: `${t.reviewText}\n${getPublicBaseUrl()}/cs/admin?tab=analytics` }).catch(() => {});
      const marked = await db.from('site_settings').upsert({ key: 'analytics.review_sent', value: half, is_public: false }, { onConflict: 'key' });
      if (marked.error) throw marked.error;
      result.reminded = true;
    }
    await recordCronRun('analytics', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/analytics]', error instanceof Error ? error.message : error);
    await recordCronRun('analytics', false, result);
    return jsonError('server_error', 500);
  }
}
