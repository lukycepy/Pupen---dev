import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import { getServerSupabase } from '@/lib/supabase-server';
import { buildDiscordMessage, isDiscordWebhookUrl } from '@/lib/integrations/discord';

export const WEBHOOK_EVENTS = ['event.published', 'news.published', 'ticket.order'] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number] | 'test';
export type WebhookKind = 'generic' | 'discord';

export type WebhookEndpointRow = {
  id: string;
  name: string;
  url: string;
  kind: WebhookKind;
  secret: string | null;
  events: string[];
  is_active: boolean;
  last_status: number | null;
  last_error: string | null;
  last_delivery_at: string | null;
  failure_count: number;
  created_at: string;
};

const TIMEOUT_MS = 5000;
const MAX_FAILURES_BEFORE_DISABLE = 20;

export function generateWebhookSecret() {
  return `whsec_${crypto.randomBytes(24).toString('base64url')}`;
}

/** HMAC-SHA256 podpis `${timestamp}.${body}` – příjemce ověří hlavičkou X-Pupen-Signature. */
export function signWebhookPayload(secret: string, timestamp: string, body: string) {
  return `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

function ipv4ToInt(ip: string) {
  return ip.split('.').reduce((acc, p) => (acc << 8) + Number(p), 0) >>> 0;
}
function inCidr4(ip: string, base: string, bits: number) {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

/** Jen veřejné unicast adresy (žádná loopback, privátní, link-local, CGNAT, multicast ani rezervované). */
export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const blocked: Array<[string, number]> = [
      ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
      ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
      ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
    ];
    return !blocked.some(([b, n]) => inCidr4(ip, b, n));
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]);
    if (v === '::' || v === '::1') return false;
    if (/^(fc|fd)/.test(v)) return false; // unique local
    if (/^fe[89ab]/.test(v)) return false; // link-local
    if (/^ff/.test(v)) return false; // multicast
    if (v.startsWith('2001:db8') || v.startsWith('64:ff9b') || v.startsWith('100::')) return false;
    return true;
  }
  return false;
}

/**
 * Ochrana proti SSRF: jen HTTPS na port 443, bez přihlašovacích údajů v URL, veřejný hostname,
 * který se překládá výhradně na veřejné adresy. Discord jen `discord.com/api/webhooks/…`.
 */
export async function validateWebhookUrl(raw: string, kind: WebhookKind): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let u: URL;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return { ok: false, error: 'WEBHOOK_URL_INVALID' };
  }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port !== '' && u.port !== '443')) return { ok: false, error: 'WEBHOOK_URL_INVALID' };
  if (kind === 'discord' && !isDiscordWebhookUrl(u.toString())) return { ok: false, error: 'WEBHOOK_URL_INVALID' };
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || /\.(local|localhost|internal|lan|home|corp|intranet)$/.test(host) || !host.includes('.')) {
    return { ok: false, error: 'WEBHOOK_URL_INVALID' };
  }
  if (net.isIP(host)) return isPublicIp(host) ? { ok: true, url: u } : { ok: false, error: 'WEBHOOK_URL_INVALID' };
  try {
    const addrs = await dns.lookup(host, { all: true, verbatim: true });
    if (!addrs.length || addrs.some((a) => !isPublicIp(a.address))) return { ok: false, error: 'WEBHOOK_URL_INVALID' };
  } catch {
    return { ok: false, error: 'WEBHOOK_URL_INVALID' };
  }
  return { ok: true, url: u };
}

type DeliveryResult = { ok: boolean; status: number | null; error: string | null; durationMs: number };

async function deliver(endpoint: WebhookEndpointRow, event: WebhookEvent, refId: string | null, data: Record<string, unknown>, mentionRoleId?: string | null): Promise<DeliveryResult> {
  const started = Date.now();
  const check = await validateWebhookUrl(endpoint.url, endpoint.kind);
  if (!check.ok) return { ok: false, status: null, error: check.error, durationMs: 0 };

  const deliveryId = crypto.randomUUID();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body =
    endpoint.kind === 'discord'
      ? JSON.stringify(buildDiscordMessage(event, data, { mentionRoleId }))
      : JSON.stringify({ id: deliveryId, event, created_at: new Date().toISOString(), data });
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'User-Agent': 'Pupen-Webhooks/1.0' };
  if (endpoint.kind === 'generic') {
    headers['X-Pupen-Event'] = event;
    headers['X-Pupen-Delivery'] = deliveryId;
    headers['X-Pupen-Timestamp'] = timestamp;
    if (endpoint.secret) headers['X-Pupen-Signature'] = signWebhookPayload(endpoint.secret, timestamp, body);
  }
  try {
    // redirect: 'manual' – přesměrování by mohlo obejít kontrolu cílové adresy.
    const res = await fetch(check.url.toString(), { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
    const ok = res.status >= 200 && res.status < 300;
    return { ok, status: res.status, error: ok ? null : `HTTP ${res.status}`, durationMs: Date.now() - started };
  } catch (e) {
    return { ok: false, status: null, error: e instanceof Error ? e.message.slice(0, 300) : 'FETCH_FAILED', durationMs: Date.now() - started };
  }
}

async function recordDelivery(endpoint: WebhookEndpointRow, event: string, refId: string | null, r: DeliveryResult) {
  const sb = getServerSupabase();
  const failures = r.ok ? 0 : (endpoint.failure_count || 0) + 1;
  await Promise.all([
    sb.from('webhook_deliveries').insert([{ endpoint_id: endpoint.id, event, ref_id: refId, ok: r.ok, status_code: r.status, error: r.error, duration_ms: r.durationMs }]),
    sb
      .from('webhook_endpoints')
      .update({
        last_status: r.status,
        last_error: r.error,
        last_delivery_at: new Date().toISOString(),
        failure_count: failures,
        // Trvale nefunkční endpoint vypneme, aby nezdržoval další rozesílky.
        ...(failures >= MAX_FAILURES_BEFORE_DISABLE ? { is_active: false } : {}),
      })
      .eq('id', endpoint.id),
  ]);
}

async function mentionRolesFor(endpointIds: string[]) {
  if (!endpointIds.length) return new Map<string, string>();
  const res = await getServerSupabase().from('discord_links').select('endpoint_id, mention_role_id').in('endpoint_id', endpointIds).not('mention_role_id', 'is', null);
  const map = new Map<string, string>();
  for (const r of (res.data || []) as Array<{ endpoint_id: string; mention_role_id: string }>) if (!map.has(r.endpoint_id)) map.set(r.endpoint_id, r.mention_role_id);
  return map;
}

/**
 * Rozešle událost všem aktivním endpointům, které ji odebírají.
 * S `dedupe` (výchozí pro publikace) se konkrétní událost pro dané `refId` rozešle jen jednou.
 */
export async function dispatchWebhookEvent(event: Exclude<WebhookEvent, 'test'>, refId: string, data: Record<string, unknown>, opts: { dedupe?: boolean } = {}) {
  const sb = getServerSupabase();
  const dedupe = opts.dedupe ?? event !== 'ticket.order';
  if (dedupe) {
    const ins = await sb.from('webhook_event_log').upsert([{ event, ref_id: refId }], { onConflict: 'event,ref_id', ignoreDuplicates: true }).select('event');
    if (ins.error) throw ins.error;
    if (!ins.data?.length) return { skipped: true, delivered: 0, failed: 0 };
  }
  const res = await sb.from('webhook_endpoints').select('*').eq('is_active', true).contains('events', [event]);
  if (res.error) throw res.error;
  const endpoints = (res.data || []) as WebhookEndpointRow[];
  const roles = await mentionRolesFor(endpoints.filter((e) => e.kind === 'discord').map((e) => e.id));
  let delivered = 0;
  let failed = 0;
  await Promise.all(
    endpoints.map(async (ep) => {
      const r = await deliver(ep, event, refId, data, roles.get(ep.id));
      if (r.ok) delivered += 1;
      else failed += 1;
      await recordDelivery(ep, event, refId, r).catch(() => {});
    }),
  );
  return { skipped: false, delivered, failed };
}

/** Tlačítko „Otestovat webhook“ – pošle testovací událost jednomu endpointu. */
export async function testWebhookEndpoint(endpoint: WebhookEndpointRow) {
  const roles = endpoint.kind === 'discord' ? await mentionRolesFor([endpoint.id]) : new Map<string, string>();
  const r = await deliver(endpoint, 'test', null, { title: 'Pupen webhook test', summary: 'Toto je testovací zpráva z administrace Pupen.', url: 'https://pupen.org' }, roles.get(endpoint.id));
  await recordDelivery(endpoint, 'test', null, r).catch(() => {});
  return r;
}

export function maskSecret(secret: string | null) {
  return secret ? `${secret.slice(0, 9)}…${secret.slice(-4)}` : null;
}
