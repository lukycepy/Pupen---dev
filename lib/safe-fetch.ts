import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** Soukromé, loopback, link-local a další nepoužitelné adresy (ochrana proti SSRF). */
export function isPrivateAddress(ip: string): boolean {
  if (ip.includes(':')) {
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return isPrivateAddress(v.slice(7));
    return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/**
 * GET jen na veřejné https adresy: DNS se ověří před každým krokem (i po přesměrování, max. 3), limit času a velikosti.
 * Vrací null při jakékoli chybě nebo zakázané adrese.
 */
export async function safeFetch(url: string, opts: { maxBytes: number; timeoutMs?: number }): Promise<{ body: Buffer; contentType: string; finalUrl: string } | null> {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    let u: URL;
    try {
      u = new URL(current);
    } catch {
      return null;
    }
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
    try {
      const addrs = isIP(u.hostname) ? [{ address: u.hostname }] : await lookup(u.hostname, { all: true });
      if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) return null;
      const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(opts.timeoutMs ?? 6000), headers: { 'User-Agent': 'PupenBot/1.0 (+https://pupen.org)' } });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return null;
        current = new URL(loc, u).toString();
        continue;
      }
      if (!res.ok || !res.body) return null;
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > opts.maxBytes) return null;
        chunks.push(chunk);
      }
      return { body: Buffer.concat(chunks), contentType: (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase(), finalUrl: u.toString() };
    } catch {
      return null;
    }
  }
  return null;
}
