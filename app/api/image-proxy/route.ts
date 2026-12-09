import { NextRequest, NextResponse } from 'next/server';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FETCH_TIMEOUT_MS = 5_000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const ALLOWED_PORTS = new Set(['', '80', '443']);
// SVG záměrně chybí: může obsahovat skripty a servírovali bychom je z naší domény.
const ALLOWED_CONTENT_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
]);

class ProxyError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function ipv4ToInt(ip: string) {
  return ip.split('.').reduce((acc, part) => (acc << 8) + (Number(part) & 0xff), 0) >>> 0;
}

function inV4Cidr(ip: string, base: string, bits: number) {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

const BLOCKED_V4: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local vč. 169.254.169.254 (cloud metadata)
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

function isBlockedIpv4(ip: string) {
  return BLOCKED_V4.some(([base, bits]) => inV4Cidr(ip, base, bits));
}

function isBlockedIpv6(raw: string) {
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (ip === '::' || ip === '::1') return true;
  // IPv4-mapped / NAT64 adresy (::ffff:10.0.0.1, 64:ff9b::7f00:1 …)
  const embeddedV4 = ip.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (embeddedV4) return isBlockedIpv4(embeddedV4[1]);
  if (ip.startsWith('::ffff:') || ip.startsWith('64:ff9b:')) return true;
  const first = parseInt(ip.split(':')[0] || '0', 16);
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((first & 0xff00) === 0xff00) return true; // multicast
  if (ip.startsWith('2001:db8:') || ip.startsWith('2001:0db8:')) return true;
  return false;
}

function isBlockedIp(ip: string) {
  const family = isIP(ip);
  if (family === 4) return isBlockedIpv4(ip);
  if (family === 6) return isBlockedIpv6(ip);
  return true;
}

async function assertSafeUrl(value: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ProxyError('Invalid url', 400);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ProxyError('Invalid url', 400);
  if (url.username || url.password) throw new ProxyError('Invalid url', 400);
  if (!ALLOWED_PORTS.has(url.port)) throw new ProxyError('Port not allowed', 400);

  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new ProxyError('Host not allowed', 403);
  }

  if (isIP(host)) {
    if (isBlockedIp(host)) throw new ProxyError('Host not allowed', 403);
    return url;
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new ProxyError('Host not resolvable', 502);
  }
  if (!addresses.length || addresses.some((a) => isBlockedIp(a.address))) {
    throw new ProxyError('Host not allowed', 403);
  }
  return url;
}

async function fetchWithSafeRedirects(initialUrl: string, signal: AbortSignal) {
  let current = initialUrl;
  for (let i = 0; i <= MAX_REDIRECTS; i += 1) {
    const url = await assertSafeUrl(current);
    const res = await fetch(url, {
      headers: {
        'user-agent': 'Mozilla/5.0 Pupen/1.0',
        accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9',
      },
      redirect: 'manual',
      cache: 'no-store',
      signal,
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!location) throw new ProxyError('Upstream image failed', 502);
      current = new URL(location, url).toString();
      continue;
    }
    return res;
  }
  throw new ProxyError('Too many redirects', 502);
}

async function readLimited(res: Response, maxBytes: number) {
  const declared = Number(res.headers.get('content-length') || '');
  if (Number.isFinite(declared) && declared > maxBytes) throw new ProxyError('Image too large', 413);
  if (!res.body) throw new ProxyError('Upstream image failed', 502);

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new ProxyError('Image too large', 413);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function GET(req: NextRequest) {
  const remoteUrl = req.nextUrl.searchParams.get('url') || '';
  if (!remoteUrl || remoteUrl.length > 2048) {
    return new NextResponse('Invalid url', { status: 400 });
  }

  try {
    const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    const res = await fetchWithSafeRedirects(remoteUrl, signal);

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return new NextResponse('Upstream image failed', { status: 502 });
    }

    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
      await res.body?.cancel().catch(() => {});
      return new NextResponse('Unsupported content type', { status: 415 });
    }

    const bytes = await readLimited(res, MAX_BYTES);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch (error: unknown) {
    if (error instanceof ProxyError) return new NextResponse(error.message, { status: error.status });
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') return new NextResponse('Upstream timeout', { status: 504 });
    return new NextResponse('Image proxy failed', { status: 502 });
  }
}
