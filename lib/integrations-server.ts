import { createHash, createHmac, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { DEFAULT_INTEGRATIONS, isPrivateAddress, parseYoutubeFeed, type IntegrationsConfig, type Video } from '@/lib/integrations';
import { mailcowConfigured } from '@/lib/mailcow';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

const db = () => getServerSupabase();
export const INTEGRATIONS_KEY = 'integrations.config';

export async function loadIntegrations(): Promise<IntegrationsConfig> {
  const { data, error } = await db().from('site_settings').select('value').eq('key', INTEGRATIONS_KEY).maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_INTEGRATIONS, ...((data?.value as Partial<IntegrationsConfig> | null) ?? {}) };
}

/** Nastavení jen když je modul zveřejněný; chyba = vše vypnuto. */
export async function activeIntegrations(): Promise<IntegrationsConfig> {
  try {
    const { data } = await db().from('module_settings').select('visibility').eq('module_key', 'integrations').maybeSingle();
    return data && data.visibility !== 'hidden' ? await loadIntegrations() : DEFAULT_INTEGRATIONS;
  } catch {
    return DEFAULT_INTEGRATIONS;
  }
}

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
export function newApiKey() {
  const key = `pup_${randomBytes(24).toString('base64url')}`;
  return { key, prefix: key.slice(0, 8), hash: hashKey(key) };
}

/** Platný klíč z `Authorization: Bearer pup_…` s daným oprávněním. */
export async function apiKeyAllows(req: Request, scope: string): Promise<boolean> {
  const key = req.headers.get('authorization')?.match(/^Bearer\s+(pup_[\w-]{20,})$/)?.[1];
  if (!key) return false;
  const { data } = await db().from('api_keys').select('id, scopes, revoked_at').eq('hash', hashKey(key)).maybeSingle();
  if (!data || data.revoked_at || !(data.scopes as string[]).includes(scope)) return false;
  await db().from('api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', data.id);
  return true;
}

async function safeHttps(url: string): Promise<URL> {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.username || u.password) throw new Error('Jen HTTPS bez přihlašovacích údajů');
  const addresses = await lookup(u.hostname, { all: true });
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new Error('Cílová adresa není veřejná');
  return u;
}

async function post(url: string, body: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { 'Content-Type': 'application/json', ...headers }, body });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

type Hook = { kind: 'http' | 'telegram' | 'cloudflare'; target: string; secret: string };

async function deliver(hook: Hook, event: string, payload: { title?: string; slug?: string; at?: string }) {
  const url = `${getPublicBaseUrl()}/cs/${event.startsWith('event') ? 'akce' : 'aktuality'}/${payload.slug}`;
  if (hook.kind === 'telegram') {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) throw new Error('TELEGRAM_BOT_TOKEN není nastaven');
    const heading = event === 'event.cancelled' ? 'Zrušeno' : event === 'event.published' ? 'Nová akce' : 'Nový článek';
    await post(`https://api.telegram.org/bot${token}/sendMessage`, JSON.stringify({ chat_id: hook.target, text: `${heading}: ${payload.title}\n${url}` }));
  } else if (hook.kind === 'cloudflare') {
    const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ZONE_ID: zone } = process.env;
    if (!token || !zone) throw new Error('CLOUDFLARE_API_TOKEN / CLOUDFLARE_ZONE_ID nejsou nastaveny');
    await post(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zone)}/purge_cache`, JSON.stringify({ purge_everything: true }), { Authorization: `Bearer ${token}` });
  } else {
    const target = await safeHttps(hook.target);
    const body = JSON.stringify({ event, data: { ...payload, url }, sent_at: new Date().toISOString() });
    await post(target.href, body, { 'X-Pupen-Event': event, 'X-Pupen-Signature': `sha256=${createHmac('sha256', hook.secret).update(body).digest('hex')}` });
  }
}

/** Doručení s opakováním (1, 2, 4, 8 minut); po pátém pokusu se vzdá. */
export async function processDeliveries(): Promise<{ sent: number; failed: number }> {
  const { data, error } = await db().from('webhook_deliveries').select('id, event, payload, attempts, hook:webhooks(kind, target, secret)').is('done_at', null).lt('attempts', 5).lte('next_at', new Date().toISOString()).order('next_at').limit(30);
  if (error) throw error;
  const result = { sent: 0, failed: 0 };
  for (const d of data ?? []) {
    const attempts = (d.attempts as number) + 1;
    const claim = await db().from('webhook_deliveries').update({ attempts, next_at: new Date(Date.now() + 60_000 * 2 ** (attempts - 1)).toISOString() }).eq('id', d.id).eq('attempts', d.attempts).select('id');
    if (!claim.data?.length) continue;
    try {
      await deliver(d.hook as unknown as Hook, d.event as string, d.payload as { title?: string });
      await db().from('webhook_deliveries').update({ done_at: new Date().toISOString(), error: '' }).eq('id', d.id);
      result.sent++;
    } catch (e) {
      // Chyba fetch může obsahovat adresu s tokenem, ukládá se jen krátký text.
      await db().from('webhook_deliveries').update({ error: (e instanceof Error ? e.message : 'chyba').replace(/bot[\w:-]+/g, 'bot…').slice(0, 300) }).eq('id', d.id);
      result.failed++;
    }
  }
  await db().from('webhook_deliveries').delete().lt('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString());
  return result;
}

/** Publikace schválených příspěvků na Facebook stránku (INT-017). */
export async function publishSocial(): Promise<number> {
  const { META_PAGE_ID: page, META_PAGE_TOKEN: token } = process.env;
  if (!page || !token) return 0;
  const { data, error } = await db().from('pr_posts').select('id, copy, hashtags, url').eq('stage', 'approval').not('approved_by', 'is', null).lte('publish_at', new Date().toISOString()).contains('channels', ['facebook']).limit(5);
  if (error) throw error;
  let published = 0;
  for (const p of data ?? []) {
    // Nejdřív přepnout stav, aby se příspěvek nikdy nezveřejnil dvakrát.
    const claim = await db().from('pr_posts').update({ stage: 'published' }).eq('id', p.id).eq('stage', 'approval').select('id');
    if (!claim.data?.length) continue;
    try {
      await post(`https://graph.facebook.com/v21.0/${encodeURIComponent(page)}/feed`, JSON.stringify({ message: [p.copy, p.hashtags].filter(Boolean).join('\n\n'), link: p.url || undefined }), { Authorization: `Bearer ${token}` });
      published++;
    } catch (e) {
      await db().from('pr_posts').update({ stage: 'approval' }).eq('id', p.id);
      console.error('[integrations] Facebook:', e instanceof Error ? e.message : e);
    }
  }
  return published;
}

export async function latestVideos(): Promise<Video[]> {
  const channel = (await activeIntegrations()).youtube_channel;
  if (!/^UC[\w-]{22}$/.test(channel)) return [];
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  return res?.ok ? parseYoutubeFeed(await res.text()) : [];
}

/** Jen zda je integrace nastavená, hodnoty se nikdy nevracejí. */
export function integrationStatus(): { key: string; ok: boolean }[] {
  const env = (...names: string[]) => names.every((n) => !!process.env[n]);
  return [
    { key: 'smtp', ok: env('SMTP_HOST') },
    { key: 'mailcow', ok: mailcowConfigured() },
    { key: 'fio', ok: env('FIO_API_TOKEN') },
    { key: 'bank_imap', ok: env('FIN_IMAP_HOST') },
    { key: 'inbox_imap', ok: env('INBOX_IMAP_HOST') },
    { key: 'sentry', ok: env('SENTRY_DSN') || env('NEXT_PUBLIC_SENTRY_DSN') },
    { key: 'push', ok: env('VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY') },
    { key: 'turnstile', ok: env('TURNSTILE_SECRET_KEY', 'NEXT_PUBLIC_TURNSTILE_SITE_KEY') },
    { key: 'meta', ok: env('META_PAGE_ID', 'META_PAGE_TOKEN') },
    { key: 'telegram', ok: env('TELEGRAM_BOT_TOKEN') },
    { key: 'cloudflare', ok: env('CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ZONE_ID') },
    { key: 'backup', ok: env('BACKUP_KEY', 'BACKUP_RCLONE_REMOTE') },
  ];
}
