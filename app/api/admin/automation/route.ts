import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { AUTOMATIONS, RULE_ACTIONS, RULE_TRIGGERS } from '@/lib/automation';
import { AUTOMATION_KEY, loadAutomationConfig } from '@/lib/automation-config';
import { CRON_JOBS, cronJobsList } from '@/lib/cron-jobs';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const isAdmin = (role: string) => role === 'admin' || role === 'superadmin';

export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'automation', 'view');
    const db = getServerSupabase();
    const file = new URL(req.url).searchParams.get('file');
    if (file) {
      // Účetní exporty obsahují protistrany plateb, proto jen admin a superadmin.
      if (!isAdmin(ctx.profile.role)) return jsonError('forbidden', 403);
      if (!/^ucetnictvi-\d{4}-\d{2}\.csv$/.test(file)) return jsonError('not_found', 404);
      const res = await db.storage.from('automation-exports').download(file);
      if (res.error) return jsonError('not_found', 404);
      return new NextResponse(res.data, { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${file}"` } });
    }
    const [config, runs, outbox, exports] = await Promise.all([
      loadAutomationConfig(),
      db.from('cron_runs').select('job, last_run_at, ok'),
      db.from('mail_outbox').select('id', { count: 'exact', head: true }),
      db.storage.from('automation-exports').list('', { limit: 48, sortBy: { column: 'name', order: 'desc' } }),
    ]);
    return NextResponse.json(
      { config, cron: cronJobsList((runs.data ?? []) as { job: string; last_run_at: string; ok: boolean }[]), waiting: outbox.count ?? 0, exports: (exports.data ?? []).map((f) => f.name), canRun: isAdmin(ctx.profile.role) },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/automation');
  }
}

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('job'), key: z.enum(AUTOMATIONS), enabled: z.boolean(), value: z.string().max(4000) }),
  z.object({ action: z.literal('rules'), rules: z.array(z.object({ trigger: z.enum(RULE_TRIGGERS), action: z.enum(RULE_ACTIONS), text: z.string().trim().min(1).max(200), to: z.string().max(500) })).max(20) }),
  z.object({ action: z.literal('run'), job: z.enum([...CRON_JOBS]) }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'automation', 'edit');
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const body = parsed.data;
    // Úlohy rozesílají e-maily a mění oprávnění, proto je nastavuje a spouští jen admin/superadmin.
    if (!isAdmin(ctx.profile.role)) return jsonError('forbidden', 403);
    let status: number | undefined;
    if (body.action === 'run') {
      const secret = process.env.CRON_SECRET;
      if (!secret) return jsonError('not_configured', 503);
      const res = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/cron/${body.job}`, { method: 'POST', headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(60_000) });
      status = res.status;
    } else {
      const config = await loadAutomationConfig();
      if (body.action === 'job') config.jobs[body.key] = { enabled: body.enabled, value: body.value };
      else config.rules = body.rules;
      const { error } = await getServerSupabase().from('site_settings').upsert({ key: AUTOMATION_KEY, value: config, is_public: false }, { onConflict: 'key' });
      if (error) throw error;
    }
    await logAdminAction(ctx, { action: `automation.${body.action}`, targetType: 'automation', newValue: body });
    return NextResponse.json({ ok: status === undefined || status < 300 }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/automation');
  }
}
