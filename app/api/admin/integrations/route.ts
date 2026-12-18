import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { API_SCOPES, WEBHOOK_EVENTS, WEBHOOK_KINDS, parseCnbRates } from '@/lib/integrations';
import { readSystemHealth } from '@/lib/system-health';
import { appleCertHealth } from '@/lib/apple-wallet';
import { checkBackup } from '@/lib/backup-check';
import { INTEGRATIONS_KEY, integrationStatus, loadIntegrations, newApiKey } from '@/lib/integrations-server';
import { attendanceRows } from '@/lib/integrations-stats';
import { csvCell } from '@/lib/inventory';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CNB_URL = 'https://www.cnb.cz/cs/financni-trhy/devizovy-trh/kurzy-devizoveho-trhu/kurzy-devizoveho-trhu/denni_kurz.txt';

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'integrations', 'view');
    const want = new URL(req.url).searchParams.get('export');
    if (want === 'attendance') {
      const rows = await attendanceRows();
      const csv = [['datum', 'akce', 'prihlasky', 'ucast'], ...rows.map((r) => [r.date, r.event, r.registrations, r.attended])].map((r) => r.map(csvCell).join(';')).join('\r\n');
      return new NextResponse(`\uFEFF${csv}`, { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="ucast.csv"' } });
    }
    if (want === 'rates') {
      const res = await fetch(CNB_URL, { signal: AbortSignal.timeout(8000), next: { revalidate: 3600 } }).catch(() => null);
      return NextResponse.json({ rates: res?.ok ? parseCnbRates(await res.text()) : [] }, { headers: NO_STORE_HEADERS });
    }
    const db = getServerSupabase();
    const [config, keys, hooks, deliveries, posts] = await Promise.all([
      loadIntegrations(),
      db.from('api_keys').select('id, name, prefix, scopes, created_at, last_used_at, revoked_at').order('created_at', { ascending: false }),
      db.from('webhooks').select('id, kind, target, events, active').order('created_at'),
      db.from('webhook_deliveries').select('id, event, attempts, done_at, error, created_at').order('created_at', { ascending: false }).limit(30),
      db.from('pr_posts').select('id, title, canva_url').order('created_at', { ascending: false }).limit(50),
    ]);
    return NextResponse.json(
      { config, keys: keys.data ?? [], hooks: hooks.data ?? [], deliveries: deliveries.data ?? [], posts: posts.data ?? [], status: integrationStatus(), backup: await checkBackup(), appleCert: await appleCertHealth(), system: await readSystemHealth() },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/integrations');
  }
}

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('config'), config: z.object({ youtube_channel: z.string().regex(/^(UC[\w-]{22})?$/), czu_verification: z.boolean(), public_api: z.boolean(), meta_publish: z.boolean() }) }),
  z.object({ action: z.literal('key_create'), name: z.string().trim().min(1).max(80), scopes: z.array(z.enum(API_SCOPES)).min(1) }),
  z.object({ action: z.literal('key_revoke'), id: uuidSchema }),
  z.object({ action: z.literal('hook_create'), kind: z.enum(WEBHOOK_KINDS), target: z.string().trim().max(500), events: z.array(z.enum(WEBHOOK_EVENTS)).min(1) }),
  z.object({ action: z.literal('hook_delete'), id: uuidSchema }),
  z.object({ action: z.literal('canva'), id: uuidSchema, url: z.string().trim().max(500).regex(/^(https:\/\/(www\.)?canva\.com\/.*)?$/) }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'integrations', 'edit');
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    // Klíče, webhooky a přepínače otevírají data ven, proto jen admin a superadmin.
    if (b.action !== 'canva' && ctx.profile.role !== 'admin' && ctx.profile.role !== 'superadmin') return jsonError('forbidden', 403);
    const db = getServerSupabase();
    const run = async (q: PromiseLike<{ error: unknown }>) => {
      const { error } = await q;
      if (error) throw error;
    };
    let shown: { key?: string; secret?: string } = {};
    let audit: Record<string, unknown> = {};
    if (b.action === 'config') {
      await run(db.from('site_settings').upsert({ key: INTEGRATIONS_KEY, value: b.config, is_public: false }, { onConflict: 'key' }));
      audit = b.config;
    } else if (b.action === 'key_create') {
      const k = newApiKey();
      await run(db.from('api_keys').insert({ name: b.name, scopes: b.scopes, prefix: k.prefix, hash: k.hash, created_by: ctx.user.id }));
      shown = { key: k.key };
      audit = { name: b.name, scopes: b.scopes };
    } else if (b.action === 'key_revoke') await run(db.from('api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', b.id));
    else if (b.action === 'hook_create') {
      if (b.kind === 'http' && !b.target.startsWith('https://')) return jsonError('invalid', 400);
      if (b.kind === 'telegram' && !/^(-?\d+|@\w+)$/.test(b.target)) return jsonError('invalid', 400);
      const secret = b.kind === 'http' ? randomBytes(24).toString('hex') : '';
      await run(db.from('webhooks').insert({ kind: b.kind, target: b.kind === 'cloudflare' ? '' : b.target, secret, events: b.events }));
      if (secret) shown = { secret };
      // Adresa webhooku může obsahovat token, do auditu nepatří.
      audit = { kind: b.kind, events: b.events };
    } else if (b.action === 'hook_delete') await run(db.from('webhooks').delete().eq('id', b.id));
    else await run(db.from('pr_posts').update({ canva_url: b.url }).eq('id', b.id));
    await logAdminAction(ctx, { action: `integrations.${b.action}`, targetType: 'integrations', details: audit });
    return NextResponse.json({ ok: true, ...shown }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/integrations');
  }
}
