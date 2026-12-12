/**
 * IP whitelist pro sandbox. Výchozí stav VYPNUTO (env `SANDBOX_IP_WHITELIST_ENABLED=false`, DB `site_settings`).
 * Bez Node API – použitelné v proxy.ts i v route handlerech.
 *
 * Pořadí čtení klientské IP: CF-Connecting-IP → první IP v X-Forwarded-For → X-Real-IP.
 * Předpoklad: aplikace je dostupná jen přes reverzní proxy, která tyto hlavičky přepisuje
 * (Caddy ve výchozím stavu přepisuje X-Forwarded-For; přímý přístup na port aplikace musí být zavřený).
 */

const IPV4 = /^(\d{1,3})(\.\d{1,3}){3}$/;

export function normalizeIp(value: string | null | undefined): string | null {
  let v = String(value || '').trim();
  if (!v || v.length > 64) return null;
  const bracket = v.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracket) v = bracket[1];
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(v)) v = v.split(':')[0];
  if (v.toLowerCase().startsWith('::ffff:') && IPV4.test(v.slice(7))) v = v.slice(7);
  if (IPV4.test(v)) return v.split('.').every((p) => Number(p) <= 255) ? v : null;
  if (v.includes(':') && /^[0-9a-f:]+$/i.test(v)) return v.toLowerCase();
  return null;
}

export function getAccessClientIp(headers: Headers): string | null {
  const cf = normalizeIp(headers.get('cf-connecting-ip'));
  if (cf) return cf;
  const xff = String(headers.get('x-forwarded-for') || '').split(',')[0];
  const first = normalizeIp(xff);
  if (first) return first;
  return normalizeIp(headers.get('x-real-ip'));
}

export function isLoopbackIp(ip: string | null) {
  if (!ip) return false;
  return ip === '::1' || /^127\./.test(ip);
}

/** Přímé lokální volání (cron, interní fetch proxy) – bez proxy hlaviček a s lokálním hostem. */
export function isDirectLocalRequest(headers: Headers) {
  if (headers.get('cf-connecting-ip') || headers.get('x-forwarded-for') || headers.get('x-real-ip')) return false;
  const host = String(headers.get('host') || '').toLowerCase().replace(/:\d+$/, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

function ipv4ToInt(ip: string) {
  return ip.split('.').reduce((acc, p) => (acc << 8) + Number(p), 0) >>> 0;
}

/** Položka seznamu: přesná IPv4/IPv6 adresa nebo IPv4 CIDR (např. 10.0.0.0/24). */
export function normalizeWhitelistEntry(raw: string): string | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  const m = s.match(/^([\d.]+)\/(\d{1,2})$/);
  if (m) {
    const base = normalizeIp(m[1]);
    const bits = Number(m[2]);
    return base && IPV4.test(base) && bits >= 0 && bits <= 32 ? `${base}/${bits}` : null;
  }
  return normalizeIp(s);
}

export function parseIpList(raw: unknown): string[] {
  const items = Array.isArray(raw) ? raw.map(String) : String(raw || '').split(/[\s,;]+/);
  const out = new Set<string>();
  for (const it of items) {
    const n = normalizeWhitelistEntry(it);
    if (n) out.add(n);
  }
  return [...out].slice(0, 200);
}

export function ipMatchesList(ip: string | null, list: string[]) {
  if (!ip) return false;
  for (const entry of list) {
    if (entry.includes('/')) {
      const [base, bitsRaw] = entry.split('/');
      if (!IPV4.test(ip)) continue;
      const bits = Number(bitsRaw);
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      if ((ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask)) return true;
    } else if (entry === ip) return true;
  }
  return false;
}

export function envWhitelistEnabled() {
  return String(process.env.SANDBOX_IP_WHITELIST_ENABLED || '').trim().toLowerCase() === 'true';
}

export function envWhitelistIps() {
  return parseIpList(process.env.SANDBOX_ALLOWED_IPS || '');
}

/** Cesty, které whitelist nikdy neblokuje (healthcheck, cron se secretem, příchozí webhooky služeb). */
export function isWhitelistExemptPath(pathname: string) {
  return (
    pathname === '/api/health' ||
    pathname.startsWith('/api/cron/') ||
    pathname.startsWith('/api/webhooks/')
  );
}

export function ipBlockedHtml(lang: 'cs' | 'en', ip: string | null) {
  const cs = lang !== 'en';
  const title = cs ? 'Přístup omezen' : 'Access restricted';
  const msg = cs
    ? 'Vaše IP není v seznamu povolených, kontaktujte prosím správce webu'
    : 'Your IP address is not on the allowed list, please contact the site administrator';
  const ipLine = ip ? `${cs ? 'Vaše IP' : 'Your IP'}: <code>${ip.replace(/[^0-9a-f:.]/gi, '')}</code>` : '';
  return `<!DOCTYPE html><html lang="${cs ? 'cs' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Pupen</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fafaf9;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1c1917}
.c{max-width:440px;margin:24px;background:#fff;border:2px solid #000;border-radius:28px;padding:40px;text-align:center;box-shadow:8px 8px 0 #16a34a}
.b{display:inline-block;font-weight:900;font-size:22px;letter-spacing:-.02em;color:#16a34a;margin-bottom:18px}h1{font-size:24px;margin:0 0 12px;font-weight:900}
p{margin:0 0 16px;line-height:1.55;color:#44403c;font-weight:600}small{color:#78716c}code{background:#f5f5f4;padding:2px 6px;border-radius:6px}</style></head>
<body><main class="c"><div class="b">Pupen</div><h1>${title}</h1><p>${msg}</p><small>${ipLine}</small></main></body></html>`;
}
