/**
 * IP klienta podle TRUSTED_PROXY_MODE (.env.example):
 *   cloudflare → cf-connecting-ip, nginx → x-real-ip, xff (výchozí) → x-forwarded-for s TRUSTED_PROXY_HOPS,
 *   none → hlavičky proxy se ignorují.
 */
export function getClientIp(headers: Headers): string | null {
  const mode = (process.env.TRUSTED_PROXY_MODE || 'xff').toLowerCase();
  if (mode === 'none') return null;
  if (mode === 'cloudflare') return clean(headers.get('cf-connecting-ip'));
  if (mode === 'nginx') return clean(headers.get('x-real-ip'));

  const xff = headers.get('x-forwarded-for');
  if (!xff) return clean(headers.get('x-real-ip'));
  const parts = xff.split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);
  // Poslední záznam přidala nejbližší důvěryhodná proxy; klient je `hops` pozic od konce.
  return clean(parts[Math.max(0, parts.length - hops)]);
}

function clean(value: string | null | undefined): string | null {
  if (!value) return null;
  let ip = value.trim();
  if (ip.startsWith('[')) ip = ip.slice(1, ip.indexOf(']'));
  // IPv4 s portem (1.2.3.4:5678)
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) ip = ip.split(':')[0];
  if (ip.startsWith('::ffff:') && /^::ffff:\d+\.\d+\.\d+\.\d+$/.test(ip)) ip = ip.slice(7);
  return ip || null;
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** Validace položky whitelistu: IPv4, IPv6, nebo CIDR rozsah (např. 192.168.0.0/24, 2001:db8::/32). */
export function isValidIpOrCidr(value: string): boolean {
  const [addr, prefix, extra] = value.trim().split('/');
  if (extra !== undefined || !addr) return false;
  const isV4 = IPV4.test(addr);
  const isV6 = !isV4 && /^[0-9a-f:]+$/i.test(addr) && addr.includes(':') && (addr.match(/::/g)?.length ?? 0) <= 1;
  if (!isV4 && !isV6) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  const n = Number(prefix);
  return isV4 ? n <= 32 : n <= 128;
}

/** Je IP ve whitelistu? (přesná shoda nebo IPv4 CIDR; IPv6 jen přesně nebo přes DB funkci). */
export function ipMatchesList(ip: string, list: string[]): boolean {
  for (const entry of list) {
    const [addr, prefix] = entry.split('/');
    if (prefix === undefined) {
      if (addr.toLowerCase() === ip.toLowerCase()) return true;
      continue;
    }
    if (IPV4.test(addr) && IPV4.test(ip)) {
      const bits = Number(prefix);
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      if (((toInt(addr) & mask) >>> 0) === ((toInt(ip) & mask) >>> 0)) return true;
    }
  }
  return false;
}

function toInt(ip: string): number {
  return ip.split('.').reduce((acc, octet) => ((acc << 8) + Number(octet)) >>> 0, 0);
}
