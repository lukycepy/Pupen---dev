import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireModulePermission } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { readOnlyGuardResponse } from '@/lib/security/read-only';
import { writeAdminAudit } from '@/lib/admin-audit';
import { badRequest, isUuid, routeError } from '@/lib/http/route-error';
import { WEBHOOK_EVENTS, generateWebhookSecret, maskSecret, testWebhookEndpoint, validateWebhookUrl, type WebhookEndpointRow } from '@/lib/integrations/webhooks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const endpointInput = z.object({
  name: z.string().trim().min(2).max(120),
  url: z.string().trim().max(1000),
  kind: z.literal('generic').default('generic'),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).max(10),
  is_active: z.boolean().default(true),
});

/** Bez tajných údajů: secret jen zkráceně. */
function publicEndpoint(e: WebhookEndpointRow) {
  return { ...e, url: e.url, secret: maskSecret(e.secret) };
}

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'integrations', 'view');
    const sb = getServerSupabase();
    const [endpoints, deliveries] = await Promise.all([
      sb.from('webhook_endpoints').select('*').eq('kind', 'generic').order('created_at', { ascending: false }),
      sb.from('webhook_deliveries').select('id, endpoint_id, event, ref_id, ok, status_code, error, duration_ms, created_at').order('created_at', { ascending: false }).limit(50),
    ]);
    for (const r of [endpoints, deliveries]) if (r.error) throw r.error;
    return NextResponse.json({
      ok: true,
      events: WEBHOOK_EVENTS,
      endpoints: ((endpoints.data || []) as WebhookEndpointRow[]).map(publicEndpoint),
      deliveries: deliveries.data || [],
    });
  } catch (e) {
    return routeError(e);
  }
}

/** POST { action: endpoint_save | endpoint_delete | endpoint_test | endpoint_rotate } */
export async function POST(req: Request) {
  const blocked = await readOnlyGuardResponse(req);
  if (blocked) return blocked;
  try {
    const { user } = await requireModulePermission(req, 'integrations', 'edit');
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sb = getServerSupabase();
    const id = isUuid(b.id) ? b.id : null;
    const now = new Date().toISOString();
    const audit = (action: string, targetId: string, details?: unknown) => writeAdminAudit({ adminEmail: user.email, action, targetId, details });

    switch (String(b.action || '')) {
      case 'endpoint_save': {
        const parsed = endpointInput.safeParse(b.endpoint);
        if (!parsed.success) return badRequest('INVALID_INPUT');
        const e = parsed.data;
        const current = id ? await sb.from('webhook_endpoints').select('*').eq('id', id).maybeSingle() : null;
        if (current?.error) throw current.error;
        if (id && !current?.data) throw new Error('NOT_FOUND');
        const prev = current?.data as WebhookEndpointRow | undefined;
        // Maskovanou URL (beze změny v UI) ponecháme původní.
        const url = prev && e.url === publicEndpoint(prev).url ? prev.url : e.url;
        const check = await validateWebhookUrl(url, e.kind);
        if (!check.ok) return badRequest(check.error);
        const secret = e.kind === 'generic' ? prev?.secret || generateWebhookSecret() : null;
        const row = { name: e.name, url: check.url.toString(), kind: e.kind, events: e.events, is_active: e.is_active, secret, updated_at: now };
        const res = id
          ? await sb.from('webhook_endpoints').update({ ...row, ...(e.is_active ? { failure_count: 0 } : {}) }).eq('id', id).select('*').single()
          : await sb.from('webhook_endpoints').insert([{ ...row, created_by_email: user.email }]).select('*').single();
        if (res.error) throw res.error;
        const saved = res.data as WebhookEndpointRow;
        await audit(id ? 'WEBHOOK_UPDATE' : 'WEBHOOK_CREATE', saved.id, { name: saved.name, kind: saved.kind, events: saved.events });
        // Plný secret jen při založení – potom už jen maskovaný.
        return NextResponse.json({ ok: true, endpoint: publicEndpoint(saved), secret: !id && saved.secret ? saved.secret : undefined });
      }
      case 'endpoint_rotate': {
        if (!id) return badRequest('MISSING_ID');
        const secret = generateWebhookSecret();
        const res = await sb.from('webhook_endpoints').update({ secret, updated_at: now }).eq('id', id).eq('kind', 'generic').select('id').maybeSingle();
        if (res.error) throw res.error;
        if (!res.data) throw new Error('NOT_FOUND');
        await audit('WEBHOOK_ROTATE_SECRET', id);
        return NextResponse.json({ ok: true, secret });
      }
      case 'endpoint_delete': {
        if (!id) return badRequest('MISSING_ID');
        const res = await sb.from('webhook_endpoints').delete().eq('id', id);
        if (res.error) throw res.error;
        await audit('WEBHOOK_DELETE', id);
        return NextResponse.json({ ok: true });
      }
      case 'endpoint_test': {
        if (!id) return badRequest('MISSING_ID');
        const res = await sb.from('webhook_endpoints').select('*').eq('id', id).maybeSingle();
        if (res.error) throw res.error;
        if (!res.data) throw new Error('NOT_FOUND');
        const r = await testWebhookEndpoint(res.data as WebhookEndpointRow);
        await audit('WEBHOOK_TEST', id, { ok: r.ok, status: r.status });
        return NextResponse.json({ ok: true, result: r });
      }
      default:
        return badRequest('UNKNOWN_ACTION');
    }
  } catch (e) {
    return routeError(e);
  }
}
