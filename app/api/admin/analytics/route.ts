import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { loadAnalyticsConfig, loadSummary, saveAnalyticsConfig } from '@/lib/analytics-server';
import { cronJobsList } from '@/lib/cron-jobs';
import { inBatches } from '@/lib/cron';
import { pushConfigured, sendPush } from '@/lib/push';
import { getServerSupabase } from '@/lib/supabase-server';
import packageInfo from '@/package.json';
import { displayName } from '@/lib/real-name';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COUNT_TABLES = ['profiles', 'events', 'event_registrations', 'articles', 'admin_audit_logs', 'web_stats', 'push_subscriptions'] as const;

export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'analytics', 'view');
    const db = getServerSupabase();
    const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get('days')) || 90, 7), 365);
    const started = Date.now();
    await db.from('module_settings').select('module_key').limit(1);
    const latency = Date.now() - started;
    const [summary, feedback, errors, roadmap, owners, modules, cron, people, counts] = await Promise.all([
      loadSummary(days),
      db.from('web_feedback').select('id, rating, body, path, created_at').order('created_at', { ascending: false }).limit(100),
      db.from('app_errors').select('signature, message, path, hits, last_seen').order('last_seen', { ascending: false }).limit(50),
      db.from('roadmap_items').select('*').order('created_at', { ascending: false }).limit(300),
      db.from('module_owners').select('module_key, user_id'),
      db.from('module_settings').select('module_key, visibility').order('module_key'),
      db.from('cron_runs').select('job, last_run_at, ok'),
      db.from('profiles').select('id, full_name, username').eq('is_active', true).in('role', ['moderator', 'admin', 'superadmin']).limit(200),
      Promise.all(COUNT_TABLES.map(async (table) => [table, (await db.from(table).select('*', { count: 'exact', head: true })).count ?? null] as const)),
    ]);
    const config = await loadAnalyticsConfig();
    const slow = await db.rpc('slow_queries', { p_limit: 10 });
    return NextResponse.json(
      {
        summary,
        feedback: feedback.data ?? [],
        errors: errors.data ?? [],
        roadmap: roadmap.data ?? [],
        owners: owners.data ?? [],
        modules: modules.data ?? [],
        people: (people.data ?? []).map((p) => ({ id: p.id, name: displayName(p) })),
        config: { ...config, share_token: ctx.profile.role === 'superadmin' || ctx.profile.role === 'admin' ? config.share_token : null },
        push: pushConfigured(),
        system: {
          node: process.version,
          next: packageInfo.dependencies.next,
          latency,
          uptime: Math.round(process.uptime()),
          counts, slow: (slow.data ?? []) as { query: string; calls: number; mean_ms: number }[],
          cron: cronJobsList(cron.data ?? []),
        },
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/analytics');
  }
}

const text = (max: number) => z.string().trim().max(max);
const href = z.union([z.literal(''), z.string().max(300).regex(/^(\/(?!\/)|https?:\/\/)/)]);
const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('roadmap'), id: uuidSchema.optional(), row: z.object({ title_cs: text(200).min(1), title_en: text(200), note_cs: text(2000), note_en: text(2000), phase: z.enum(['mvp', 'v15', 'v2']), status: z.enum(['planned', 'doing', 'done']), done_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), is_public: z.boolean() }).strict() }).strict(),
  z.object({ action: z.literal('roadmap_delete'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('owner'), module_key: z.string().regex(/^[a-z_]{2,40}$/), user_id: uuidSchema.nullable() }).strict(),
  z.object({ action: z.literal('experiment'), experiment: z.object({ enabled: z.boolean(), a_cs: text(80), a_en: text(80), a_href: href, b_cs: text(80), b_en: text(80), b_href: href }).strict() }).strict(),
  z.object({ action: z.literal('share'), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('debug'), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('error_clear'), signature: z.string().max(64) }).strict(),
  z.object({ action: z.literal('push'), interest: z.enum(['party', 'lecture', 'charity', 'volunteer']).nullable().optional(), title: text(120).min(1), body: text(300), url: z.union([z.literal(''), z.string().max(200).regex(/^\/(?!\/)/)]) }).strict(),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'analytics', 'edit');
    const parsed = actionSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const db = getServerSupabase();
    const ok = <T extends { error: { message: string } | null }>(r: T): T => {
      if (r.error) throw r.error;
      return r;
    };
    const admin = ctx.profile.role === 'admin' || ctx.profile.role === 'superadmin';
    let result: Record<string, unknown> = { ok: true };

    switch (body.action) {
      case 'roadmap':
        ok(body.id ? await db.from('roadmap_items').update(body.row).eq('id', body.id) : await db.from('roadmap_items').insert(body.row));
        break;
      case 'roadmap_delete':
        ok(await db.from('roadmap_items').delete().eq('id', body.id));
        break;
      case 'owner':
        ok(body.user_id ? await db.from('module_owners').upsert({ module_key: body.module_key, user_id: body.user_id }) : await db.from('module_owners').delete().eq('module_key', body.module_key));
        break;
      case 'experiment':
        await saveAnalyticsConfig({ ...(await loadAnalyticsConfig()), experiment: body.experiment });
        break;
      case 'share':
      case 'debug': {
        // Veřejný odkaz a podrobné logování smí zapnout jen admin.
        if (!admin) return jsonError('forbidden', 403);
        const config = await loadAnalyticsConfig();
        if (body.action === 'share') config.share_token = body.enabled ? randomBytes(24).toString('hex') : null;
        else config.debug_until = body.enabled ? new Date(Date.now() + 15 * 60_000).toISOString() : null;
        await saveAnalyticsConfig(config);
        break;
      }
      case 'error_clear':
        ok(await db.from('app_errors').delete().eq('signature', body.signature));
        break;
      case 'push': {
        // Urgentní oznámení (DEV-007, COM-025): všem, kdo si je v portálu zapnuli.
        if (!pushConfigured()) return jsonError('not_configured', 409);
        ok(await db.from('push_messages').insert({ title: body.title, body: body.body, url: body.url }));
        // Cílení podle zájmu člena (nevybráno = všichni odběratelé).
        let subsQuery = db.from('push_subscriptions').select('endpoint').limit(2000);
        if (body.interest) {
          const ids = (ok(await db.from('profiles').select('id').contains('interests', [body.interest]).eq('is_active', true).limit(5000)).data ?? []).map((p) => p.id as string);
          if (!ids.length) {
            result = { ok: true, count: 0 };
            break;
          }
          subsQuery = subsQuery.in('user_id', ids);
        }
        const subs = ok(await subsQuery).data ?? [];
        let sent = 0;
        await inBatches(subs, 20, 200, async (s) => {
          const state = await sendPush(s.endpoint as string);
          if (state === 'ok') sent++;
          else if (state === 'gone') await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
        });
        result = { ok: true, count: sent };
        break;
      }
    }
    await logAdminAction(ctx, { action: `analytics.${body.action}`, targetType: 'analytics', targetId: ('id' in body && body.id) || 'analytics', ...(body.action === 'push' ? { newValue: { interest: body.interest ?? 'all' } } : {}) });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/analytics');
  }
}
