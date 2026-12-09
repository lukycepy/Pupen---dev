/**
 * Zjištění klientské IP bez slepé důvěry v hlavičky od klienta.
 *
 * Režim určuje env `TRUSTED_PROXY_MODE`:
 * - `cloudflare` – jen `cf-connecting-ip` (aplikace musí být dostupná jen přes Cloudflare).
 * - `nginx`      – jen `x-real-ip` (Nginx ji přepisuje: `proxy_set_header X-Real-IP $remote_addr`).
 * - `xff`        – (výchozí; Caddy i Nginx s `$proxy_add_x_forwarded_for`) bere se záznam
 *                  z `x-forwarded-for` počítaný ZPRAVA: přeskočí se `TRUSTED_PROXY_HOPS - 1`
 *                  záznamů (výchozí 1 = poslední záznam přidaný naší proxy). Levé záznamy
 *                  může klient podvrhnout, proto se nepoužívají.
 * - `none`       – žádné hlavičky (aplikace běží bez reverzní proxy) → null.
 */
export type TrustedProxyMode = 'cloudflare' | 'nginx' | 'xff' | 'none';

export function getTrustedProxyMode(): TrustedProxyMode {
  const raw = String(process.env.TRUSTED_PROXY_MODE || '').trim().toLowerCase();
  if (raw === 'cloudflare' || raw === 'cf') return 'cloudflare';
  if (raw === 'nginx' || raw === 'x-real-ip') return 'nginx';
  if (raw === 'none' || raw === 'direct') return 'none';
  return 'xff';
}

function getTrustedHops(): number {
  const n = Math.floor(Number(process.env.TRUSTED_PROXY_HOPS || 1));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 10) : 1;
}

const IPV4 = /^(\d{1,3})(\.\d{1,3}){3}$/;
const IPV6 = /^[0-9a-f:.]+$/i;

function normalizeIp(value: string | null | undefined): string | null {
  let v = String(value || '').trim();
  if (!v || v.length > 64) return null;
  // "[::1]:1234" nebo "1.2.3.4:5678" → bez portu
  const bracket = v.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracket) v = bracket[1];
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(v)) v = v.split(':')[0];
  if (v.toLowerCase().startsWith('::ffff:') && IPV4.test(v.slice(7))) v = v.slice(7);
  if (IPV4.test(v)) return v.split('.').every((p) => Number(p) <= 255) ? v : null;
  if (v.includes(':') && IPV6.test(v)) return v.toLowerCase();
  return null;
}

export function getClientIpFromHeaders(headers: Headers): string | null {
  const mode = getTrustedProxyMode();
  if (mode === 'none') return null;
  if (mode === 'cloudflare') return normalizeIp(headers.get('cf-connecting-ip'));
  if (mode === 'nginx') return normalizeIp(headers.get('x-real-ip'));

  const xff = headers.get('x-forwarded-for');
  if (!xff) return null;
  const parts = xff.split(',').map((p) => p.trim()).filter(Boolean);
  const idx = parts.length - getTrustedHops();
  if (idx < 0) return null;
  return normalizeIp(parts[idx]);
}

export function getClientIp(req: Request): string | null {
  return getClientIpFromHeaders(req.headers);
}
