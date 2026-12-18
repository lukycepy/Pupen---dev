import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { adminToolsOn, notify } from '@/lib/admin-tools-server';
import { acquireCronLock, cronAuthorized, recordCronRun } from '@/lib/cron';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Denně: zprávy čekající déle než 3 dny (ADM-032) a úklid deníků. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return jsonError('unauthorized', 401);
  if (!(await acquireCronLock(req))) return new Response(JSON.stringify({ skipped: 'locked' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  const result = { overdue: 0 };
  try {
    const db = getServerSupabase();
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    if (await adminToolsOn()) {
      const late = await db.from('contact_messages').update({ sla_notified_at: new Date().toISOString() }).neq('status', 'resolved').lt('created_at', ago(3)).is('sla_notified_at', null).select('id, assignee');
      if (late.error) throw late.error;
      result.overdue = late.data.length;
      if (late.data.length) {
        const admins = await db.from('profiles').select('id').in('role', ['admin', 'superadmin']).eq('is_active', true);
        const ids = new Set([...(admins.data ?? []).map((a) => a.id as string), ...late.data.map((m) => m.assignee as string | null).filter((x): x is string => !!x)]);
        await notify([...ids], `Zprávy čekají déle než 3 dny: ${late.data.length}`, '/cs/admin');
      }
    }
    for (const r of await Promise.all([
      db.from('email_log').delete().lt('created_at', ago(30)),
      db.from('notifications').delete().lt('created_at', ago(90)),
      db.from('admin_presence').delete().lt('seen_at', ago(1)),
    ])) if (r.error) throw r.error;
    await recordCronRun('admin-tools', true, result);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[cron/admin-tools]', error instanceof Error ? error.message : error);
    await recordCronRun('admin-tools', false, result);
    return jsonError('server_error', 500);
  }
}
